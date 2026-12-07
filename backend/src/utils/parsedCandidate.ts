import type { Confidence } from '../../generated/prisma/enums.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { serializeAiSummary } from './aiSummary.js';

export type ParsedResume = {
  profile: {
    name: string;
    email: string;
    board: string;
    grade10: string;
    grade12: string;
    gpa: string;
    degree: string;
    summary: string;
    aiSummary?: {
      summary: string;
      keyInsights: string[];
      growthAreas: string[];
    };
    activities: string[];
    achievements: string[];
    strengths: string[];
    growthAreas: string[];
    skills: string[];
    academicRecords: AcademicRecord[];
    competitiveExams: CompetitiveExam[];
  };
  essays: Array<{ title: string; content: string }>;
  parsedFields: Array<{ field: string; value: string; confidence: Confidence; source: string }>;
};

type EnrichedParsedField = {
  field: string;
  value: string;
  confidence: Confidence;
  source: string;
  payload: Prisma.InputJsonValue;
};

type AcademicRecord = {
  standard: string;
  schoolName: string;
  board: string;
  yearOfPassing: string;
  markingScheme: string;
  obtainedPercentageOrCgpa: string;
  subjects: Array<{
    subject: string;
    maximumMarksOrGrade: string;
    obtainedMarksOrGrade: string;
  }>;
};

type CompetitiveExam = {
  examName: string;
  status: string | null;
  testDate: string | null;
  rollNumber: string | null;
  sectionScores: Array<{
    section: string;
    score: string;
  }>;
  totalScore: string | null;
  rankOrPercentile: string | null;
  result: string | null;
};

const buildSummary = (parts: Array<string | null>) => parts.filter(Boolean).join(' | ');

const buildAcademicRecordFieldRows = (records: AcademicRecord[]): EnrichedParsedField[] =>
  records.flatMap((record) => {
    const subjectRows: EnrichedParsedField[] = record.subjects.map((subject) => ({
      field: `${record.standard || 'Academic'} - ${subject.subject || 'Subject'}`.slice(0, 100),
      value: buildSummary([
        subject.maximumMarksOrGrade ? `Max: ${subject.maximumMarksOrGrade}` : null,
        subject.obtainedMarksOrGrade ? `Obtained: ${subject.obtainedMarksOrGrade}` : null,
      ]),
      confidence: 'low',
      source: 'academicRecords.subjects',
      payload: {
        standard: record.standard,
        schoolName: record.schoolName,
        board: record.board,
        yearOfPassing: record.yearOfPassing,
        markingScheme: record.markingScheme,
        obtainedPercentageOrCgpa: record.obtainedPercentageOrCgpa,
        subject,
      },
    }));

    return [
      {
        field: record.standard || 'Academic Record',
        value: buildSummary([
          record.standard ? `Standard: ${record.standard}` : null,
          record.schoolName ? `School: ${record.schoolName}` : null,
          record.board ? `Board: ${record.board}` : null,
          record.yearOfPassing ? `Year: ${record.yearOfPassing}` : null,
          record.markingScheme ? `Marking Scheme: ${record.markingScheme}` : null,
          record.obtainedPercentageOrCgpa ? `Obtained: ${record.obtainedPercentageOrCgpa}` : null,
        ]),
        confidence: 'low',
        source: 'academicRecords',
        payload: record,
      },
      ...subjectRows,
    ];
  });

const buildCompetitiveExamFieldRows = (exams: CompetitiveExam[]): EnrichedParsedField[] =>
  exams.flatMap((exam) => {
    const sectionRows: EnrichedParsedField[] = exam.sectionScores.map((section) => ({
      field: `${exam.examName || 'Competitive Exam'} - ${section.section || 'Section'}`.slice(0, 100),
      value: section.score ? `Score: ${section.score}` : '',
      confidence: 'low',
      source: 'competitiveExams.sectionScores',
      payload: {
        examName: exam.examName,
        status: exam.status,
        testDate: exam.testDate,
        rollNumber: exam.rollNumber,
        totalScore: exam.totalScore,
        rankOrPercentile: exam.rankOrPercentile,
        result: exam.result,
        section,
      },
    }));

    return [
      {
        field: exam.examName || 'Competitive Exam',
        value: buildSummary([
          exam.examName ? `Exam: ${exam.examName}` : null,
          exam.status ? `Status: ${exam.status}` : null,
          exam.testDate ? `Test Date: ${exam.testDate}` : null,
          exam.rollNumber ? `Roll Number: ${exam.rollNumber}` : null,
          exam.totalScore ? `Total Score: ${exam.totalScore}` : null,
          exam.rankOrPercentile ? `Rank/Percentile: ${exam.rankOrPercentile}` : null,
          exam.result ? `Result: ${exam.result}` : null,
        ]),
        confidence: 'low',
        source: 'competitiveExams',
        payload: exam,
      },
      ...sectionRows,
    ];
  });

const buildEnrichedParsedFields = (parsed: ParsedResume): EnrichedParsedField[] => {
  const parsedFieldRows: EnrichedParsedField[] = parsed.parsedFields.map((field: { field: string; value: string; confidence: Confidence; source: string }) => ({
    field: field.field,
    value: field.value,
    confidence: field.confidence,
    source: field.source,
    payload: { source: 'parsedFields' },
  }));

  const academicRecordRows = buildAcademicRecordFieldRows(parsed.profile.academicRecords);
  const competitiveExamRows = buildCompetitiveExamFieldRows(parsed.profile.competitiveExams);

  return [...parsedFieldRows, ...academicRecordRows, ...competitiveExamRows];
};

export function buildParsedCandidateData(parsed: ParsedResume, identity: { name: string; email: string }) {
  const { profile } = parsed;
  return {
    ...identity,
    board: profile.board,
    grade10: profile.grade10,
    grade12: profile.grade12,
    gpa: profile.gpa,
    degree: profile.degree,
    summary: profile.summary || null,
    aiSummary: serializeAiSummary(profile.aiSummary),
    activities: profile.activities,
    achievements: profile.achievements,
    strengths: profile.strengths,
    growthAreas: profile.growthAreas,
    skills: profile.skills,
    essays: { create: parsed.essays },
    parsedFields: { create: buildEnrichedParsedFields(parsed) },
    academicRecords: {
      create: profile.academicRecords.map(({ subjects, ...record }) => ({
        ...record,
        subjects: { create: subjects },
      })),
    },
    competitiveExams: {
      create: profile.competitiveExams.map(({ sectionScores, ...exam }) => ({
        ...exam,
        sectionScores: { create: sectionScores },
      })),
    },
  } satisfies Omit<Prisma.CandidateUncheckedCreateInput, 'workspaceId'>;
}
