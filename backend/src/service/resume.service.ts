import { GEMINI_MODEL, GEMINI_TIMEOUTS, getGeminiModel } from '../config/gemini.js';
import { buildResumeParsingPrompt } from '../utils/prompt.js';
import { extractJsonFromModelText, jsonToStringArray } from '../utils/helper.js';
import { RESUME_BUCKET, s3 } from '../config/aws.js';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { PDFParse } from 'pdf-parse';
import { prisma } from '../utils/prismaClient.js';
import type { Confidence } from '../../generated/prisma/enums.js';
import { buildParsedCandidateData, type ParsedResume } from '../utils/parsedCandidate.js';

const streamToBuffer = async (stream: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
};

const extractText = async (bucket: string, key: string) => {
  const command = new GetObjectCommand({ Bucket: bucket, Key: key });
  const response = await s3.send(command);

  if (!response.Body) throw new Error("Empty S3 object body");

  const buffer = await streamToBuffer(response.Body as NodeJS.ReadableStream);
  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
};


export const parseResume = async (pdfText: string, workspaceId: number): Promise<ParsedResume> => {
  const prompt = buildResumeParsingPrompt(pdfText);

  const model = await getGeminiModel(workspaceId, GEMINI_MODEL, GEMINI_TIMEOUTS.resumeParse);
  const response = await model.generateContent({
    contents: [{
      role: 'user',
      parts: [{ text: prompt }],
    }],
    // Extraction, not creative writing: low temperature + JSON mode for consistent, parseable output.
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
  });
  
  const text = response.response.text();

  const jsonText = extractJsonFromModelText(text);
  const parsed = JSON.parse(jsonText) as {
    profile?: Record<string, unknown>;
    aiSummary?: Record<string, unknown>;
    essays?: Array<{ title?: unknown; content?: unknown }>;
    parsedFields?: Array<{ field?: unknown; value?: unknown; confidence?: unknown; source?: unknown }>;
  };
  const profile = parsed.profile || {};
  // Prompt asks for profile.aiSummary; also accept it at the top level in case the model moves it.
  const aiSummaryRaw = (profile.aiSummary ?? parsed.aiSummary) as Record<string, unknown> | undefined;
  const safeString = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const safeArray = (value: unknown) => jsonToStringArray(value);
  const safeNestedArray = (value: unknown) => (Array.isArray(value) ? value : []);

  const essays = Array.isArray(parsed.essays)
    ? parsed.essays
        .map((essay) => ({
          title: safeString(essay?.title),
          content: safeString(essay?.content),
        }))
        .filter((essay) => essay.title || essay.content)
    : [];

  const parsedFields = Array.isArray(parsed.parsedFields)
    ? parsed.parsedFields
        .map((field) => {
          const confidence = field?.confidence;
          const safeConfidence: Confidence =
            confidence === 'high' || confidence === 'medium' || confidence === 'low'
              ? confidence
              : 'low';
          return {
            field: safeString(field?.field),
            value: safeString(field?.value),
            confidence: safeConfidence,
            source: safeString(field?.source),
          };
        })
        .filter((field) => field.field || field.value)
    : [];

  const academicRecords = safeNestedArray(profile.academicRecords).map((record) => ({
    standard: safeString((record as Record<string, unknown>)?.standard),
    schoolName: safeString((record as Record<string, unknown>)?.schoolName),
    board: safeString((record as Record<string, unknown>)?.board),
    yearOfPassing: safeString((record as Record<string, unknown>)?.yearOfPassing),
    markingScheme: safeString((record as Record<string, unknown>)?.markingScheme),
    obtainedPercentageOrCgpa: safeString((record as Record<string, unknown>)?.obtainedPercentageOrCgpa),
    subjects: safeNestedArray((record as Record<string, unknown>)?.subjects).map((subject) => ({
      subject: safeString((subject as Record<string, unknown>)?.subject),
      maximumMarksOrGrade: safeString((subject as Record<string, unknown>)?.maximumMarksOrGrade),
      obtainedMarksOrGrade: safeString((subject as Record<string, unknown>)?.obtainedMarksOrGrade),
    })),
  }));

  const competitiveExams = safeNestedArray(profile.competitiveExams).map((exam) => ({
    examName: safeString((exam as Record<string, unknown>)?.examName),
    status: safeString((exam as Record<string, unknown>)?.status) || null,
    testDate: safeString((exam as Record<string, unknown>)?.testDate) || null,
    rollNumber: safeString((exam as Record<string, unknown>)?.rollNumber) || null,
    sectionScores: safeNestedArray((exam as Record<string, unknown>)?.sectionScores).map((section) => ({
      section: safeString((section as Record<string, unknown>)?.section),
      score: safeString((section as Record<string, unknown>)?.score),
    })),
    totalScore: safeString((exam as Record<string, unknown>)?.totalScore) || null,
    rankOrPercentile: safeString((exam as Record<string, unknown>)?.rankOrPercentile) || null,
    result: safeString((exam as Record<string, unknown>)?.result) || null,
  }));

  const result = {
    profile: {
      name: safeString(profile.name),
      email: safeString(profile.email),
      board: safeString(profile.board),
      grade10: safeString(profile.grade10),
      grade12: safeString(profile.grade12),
      gpa: safeString(profile.gpa),
      degree: safeString(profile.degree),
      summary: safeString(profile.summary),
      aiSummary: aiSummaryRaw
        ? {
            summary: safeString(aiSummaryRaw.summary),
            keyInsights: safeArray(aiSummaryRaw.keyInsights),
            growthAreas: safeArray(aiSummaryRaw.growthAreas),
          }
        : undefined,
      activities: safeArray(profile.activities),
      achievements: safeArray(profile.achievements),
      strengths: safeArray(profile.strengths),
      growthAreas: safeArray(profile.growthAreas),
      skills: safeArray(profile.skills),
      academicRecords,
      competitiveExams,
    },
    essays,
    parsedFields,
  };

  return postProcess(result as ParsedResume);
};

function postProcess(parsed: ParsedResume): ParsedResume {
  const records = parsed.profile.academicRecords ?? [];

  const rec10 = records.find((record) => record.standard === '10th');
  const rec12 = records.find((record) => record.standard === '12th');

  // Always overwrite — never trust LLM for these two fields
  parsed.profile.grade10 = rec10?.obtainedPercentageOrCgpa ?? '';
  parsed.profile.grade12 = rec12?.obtainedPercentageOrCgpa ?? '';

  if (rec12) {
    parsed.profile.board = rec12.board || parsed.profile.board;
    parsed.profile.gpa = rec12.obtainedPercentageOrCgpa
      ? `${rec12.obtainedPercentageOrCgpa} (${rec12.markingScheme})`
      : '';
  }

  return parsed;
}

export const parseResumeFile = async (fileId: number, workspaceId: number) => {

  const resumeFile = await prisma.resumeFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      resumeKey: true,
    },
  });

  if (!resumeFile) {
    throw new Error('Resume file not found');
  }

  const rawText = await extractText(RESUME_BUCKET, resumeFile.resumeKey);
  const startedAt = Date.now();
  const parsed = await parseResume(rawText, workspaceId);
  console.log(`[parseResumeFile] parse finished in ${Date.now() - startedAt}ms`, {
    fileId,
    hasSummary: Boolean(parsed.profile.aiSummary?.summary),
  });

  return {
    fileId: resumeFile.id,
    rawText,
    parsed,
    parsedText: JSON.stringify(parsed),
  };
};

export const saveParsedResume = async (
  fileId: number,
  parsed: ParsedResume,
  workspaceId: number
) => {
  console.log('[saveParsedResume] start', { fileId, workspaceId });

  const resumeFile = await prisma.resumeFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      resumeUrl: true,
      resumeKey: true,
      candidateId: true,
      uploadedById: true,
    },
  });

  if (!resumeFile) {
    console.error('[saveParsedResume] resume file not found', { fileId });
    throw new Error('Resume file not found');
  }

  if (resumeFile.candidateId) {
    console.warn('[saveParsedResume] resume file already linked', {
      fileId,
      candidateId: resumeFile.candidateId,
    });
    throw new Error('Resume file is already linked to a candidate');
  }

  const email = parsed.profile.email || `unknown+${fileId}@example.local`;
  const name = parsed.profile.name || `Applicant ${fileId}`;

  // Reviewers only see candidates assigned to them, so a reviewer's own upload is
  // assigned to that reviewer. Admin uploads stay unassigned (admins see everything).
  // Checked now, not at upload time, in case the role changed in between.
  let assignedReviewerId: number | null = null;
  if (resumeFile.uploadedById) {
    const uploaderMembership = await prisma.workspaceMember.findFirst({
      where: { userId: resumeFile.uploadedById, workspaceId },
      select: { role: true },
    });
    if (uploaderMembership?.role === 'reviewer') {
      assignedReviewerId = resumeFile.uploadedById;
    }
  }

  console.log('[saveParsedResume] creating candidate', { fileId, workspaceId, assignedReviewerId });

  return await prisma.$transaction(async (tx) => {
    const candidate = await tx.candidate.create({
      data: {
        ...buildParsedCandidateData(parsed, { name, email }),
        resume: resumeFile.resumeUrl,
        resumeKey: resumeFile.resumeKey,
        workspaceId,
        assignedReviewerId,
      },
    });

    console.log('[saveParsedResume] updating resumeFile with candidateId', {
      fileId: resumeFile.id,
      candidateId: candidate.id,
    });

    await tx.resumeFile.update({
      where: { id: resumeFile.id },
      data: { candidateId: candidate.id },
    });

    console.log('[saveParsedResume] resumeFile updated', {
      fileId: resumeFile.id,
      candidateId: candidate.id,
    });

    return {
      candidateId: candidate.id,
      fileId: resumeFile.id,
    };
  });
};

