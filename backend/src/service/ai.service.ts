import { prisma } from '../utils/prismaClient.js';
import { normalizeAiSummary } from '../utils/aiSummary.js';
import { SchemaType, type ResponseSchema } from '@google/generative-ai';
import { GEMINI_TIMEOUTS, generateWithRetry, getAiModel } from '../config/gemini.js';
import { buildStructuredInterviewPrompt, type InterviewDifficulty } from '../utils/prompt.js';
import { getWorkspaceQuestionInstructions } from './questionPrompt.service.js';
import {
  evaluateGeneratedEndpointResponse,
  quickEvaluateGeneratedResponse,
  type EndpointEvaluation,
} from './aiEvaluation.service.js';
import { extractJsonFromModelText, generateToken, jsonToStringArray } from '../utils/helper.js';
import { HttpError } from '../utils/httpError.js';

interface GenerateInterviewQuestionsInput {
  /** Membership already verified by requireWorkspaceAccess. */
  workspaceId: number;
  assignedReviewerId?: number;
  candidateId?: number| null;
  role?: string;
  context?: string;
  count?: number;
  interviewDurationMinutes?: number;
  difficulty?: InterviewDifficulty;
  /** Generate a fresh set and replace the applicant's saved questions. */
  regenerate?: boolean;
}

interface GeneratedQuestion {
  dimension: 'Curiosity' | 'Depth of Thinking' | 'Learning Ability' | 'Decision-Making' | 'Intellectual Honesty';
  anchor: string;
  cognitive_type: 'trade-off' | 'reflection' | 'counterfactual' | 'abstraction' | 'failure analysis';
  difficulty: 'easy' | 'medium' | 'hard';
  question: string;
  why_this_question: string;
  /** What a strong answer covers ("- " bullets); null when not generated yet. */
  expected_answer: string | null;
  /** Saved question id (absent only for profile-less generations). */
  id?: string;
}

const DEFAULT_COUNT = 6;
const MAX_COUNT = 12;

const VALID_DIMENSIONS: GeneratedQuestion['dimension'][] = [
  'Curiosity',
  'Depth of Thinking',
  'Learning Ability',
  'Decision-Making',
  'Intellectual Honesty',
];

const VALID_COGNITIVE_TYPES: GeneratedQuestion['cognitive_type'][] = [
  'trade-off',
  'reflection',
  'counterfactual',
  'abstraction',
  'failure analysis',
];

const QUESTION_CATEGORY_MAP: Record<GeneratedQuestion['dimension'], string> = {
  'Depth of Thinking': 'academic',
  'Learning Ability': 'academic',
  Curiosity: 'motivation',
  'Decision-Making': 'problem_solving',
  'Intellectual Honesty': 'ethics',
};

const CATEGORY_TO_DIMENSION: Record<string, GeneratedQuestion['dimension']> = {
  academic: 'Depth of Thinking',
  motivation: 'Curiosity',
  leadership: 'Decision-Making',
  ethics: 'Intellectual Honesty',
  problem_solving: 'Decision-Making',
};

const QUESTIONS_RESPONSE_SCHEMA: ResponseSchema = {
  type: SchemaType.OBJECT,
  properties: {
    questions: {
      type: SchemaType.ARRAY,
      items: {
        type: SchemaType.OBJECT,
        properties: {
          question: { type: SchemaType.STRING },
          dimension: { type: SchemaType.STRING, format: 'enum', enum: [...VALID_DIMENSIONS] },
          anchor: { type: SchemaType.STRING },
          cognitive_type: { type: SchemaType.STRING, format: 'enum', enum: [...VALID_COGNITIVE_TYPES] },
          difficulty: { type: SchemaType.STRING, format: 'enum', enum: ['easy', 'medium', 'hard'] },
          why_this_question: { type: SchemaType.STRING },
          expected_answer: { type: SchemaType.STRING },
        },
        required: ['question', 'dimension', 'anchor', 'cognitive_type', 'difficulty', 'why_this_question', 'expected_answer'],
      },
    },
  },
  required: ['questions'],
};

/** Advisory-lock namespace for saving an applicant's question set. */
const QUESTION_SET_LOCK = 18_811;

const buildInterviewQuestionId = () => `IQ${generateToken(9)}`;

const clampQuestionCount = (count?: number) => {
  if (!count || Number.isNaN(count)) return DEFAULT_COUNT;
  return Math.max(1, Math.min(MAX_COUNT, Math.floor(count)));
};

const clampInterviewDuration = (minutes?: number, fallbackCount?: number) => {
  if (!minutes || Number.isNaN(minutes)) {
    return Math.max(20, (fallbackCount || DEFAULT_COUNT) * 4);
  }
  return Math.max(10, Math.floor(minutes));
};

const validateQuestions = (questions: unknown): GeneratedQuestion[] => {
  if (!Array.isArray(questions)) {
    console.error('[generateQuestions] Gemini response did not include a valid questions array');
    throw new HttpError(502, 'The AI returned an unusable response. Please try again.');
  }

  return questions.map((item) => {
    const question = item as Partial<GeneratedQuestion>;
    const difficulty = question.difficulty;
    const safeDifficulty: GeneratedQuestion['difficulty'] =
      difficulty === 'easy' || difficulty === 'medium' || difficulty === 'hard'
        ? difficulty
        : 'medium';

    const safeDimension = VALID_DIMENSIONS.includes(
      question.dimension as GeneratedQuestion['dimension']
    )
      ? (question.dimension as GeneratedQuestion['dimension'])
      : 'Depth of Thinking';

    const safeCognitiveType = VALID_COGNITIVE_TYPES.includes(
      question.cognitive_type as GeneratedQuestion['cognitive_type']
    )
      ? (question.cognitive_type as GeneratedQuestion['cognitive_type'])
      : 'reflection';

    return {
      dimension: safeDimension,
      anchor: String(question.anchor || 'Candidate profile context'),
      cognitive_type: safeCognitiveType,
      difficulty: safeDifficulty,
      question: String(question.question || '').trim(),
      why_this_question: String(
        question.why_this_question || 'Evaluates candidate reasoning under realistic constraints.'
      ),
      expected_answer: typeof question.expected_answer === 'string' && question.expected_answer.trim()
        ? question.expected_answer.trim()
        : null,
    };
  }).filter((q) => q.question.length > 0);
};

const generateQuestionsWithGemini = async (
  parsedResumeData: unknown,
  desiredCount: number,
  interviewDurationMinutes: number,
  difficulty: InterviewDifficulty,
  workspaceId: number
) => {
  const model = await getAiModel(workspaceId, 'default', GEMINI_TIMEOUTS.questionGeneration);

  const prompt = buildStructuredInterviewPrompt({
    parsedResumeData,
    totalQuestions: desiredCount,
    interviewDurationMinutes,
    difficulty,
    instructions: await getWorkspaceQuestionInstructions(workspaceId),
  });

  const result = await generateWithRetry(model, {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    // A schema makes every field (including expected_answer) required in the reply.
    generationConfig: { responseMimeType: 'application/json', responseSchema: QUESTIONS_RESPONSE_SCHEMA },
  }, 'questions');
  let parsed: { questions?: unknown };
  try {
    parsed = JSON.parse(extractJsonFromModelText(result.response.text())) as { questions?: unknown };
  } catch {
    console.error('[generateQuestions] Gemini returned text that is not JSON');
    throw new HttpError(502, 'The AI returned an unusable response. Please try again.');
  }
  // Keep the set to the size asked for; an empty set is an error, not a saved blank list.
  const questions = validateQuestions(parsed.questions).slice(0, desiredCount);
  if (!questions.length) {
    console.error('[generateQuestions] AI response contained no usable questions');
    throw new HttpError(502, 'The AI returned no usable questions. Please try again.');
  }
  return questions;
};

export interface GenerateInterviewQuestionsResult {
  candidateId: number | null;
  candidateName: string;
  role: string;
  interviewDurationMinutes: number;
  difficulty: InterviewDifficulty;
  questionCount: number;
  questions: GeneratedQuestion[];
  evaluation: EndpointEvaluation;
  generatedAt: string;
}

export const generateInterviewQuestions = async (
  input: GenerateInterviewQuestionsInput
): Promise<GenerateInterviewQuestionsResult> => {
  const desiredCount = clampQuestionCount(input.count);
  const role = (input.role || 'general').trim() || 'general';
  const difficulty: InterviewDifficulty = input.difficulty || 'medium';
  const interviewDurationMinutes = clampInterviewDuration(input.interviewDurationMinutes, desiredCount);

  let candidateName = 'Candidate';
  let candidateSkills: string[] = [];
  let candidateProfile: unknown | null = null;
  let existingQuestions: GeneratedQuestion[] | null = null;
  let existingGeneratedAt: string | null = null;

  if (input.candidateId) {
    const candidate = await prisma.candidate.findFirst({
      where: {
        id: Number(input.candidateId),
        workspaceId: input.workspaceId,
        isDeleted: false,
        ...(input.assignedReviewerId === undefined ? {} : { assignedReviewerId: input.assignedReviewerId }),
      },
      // Only what the questions need. Not sent to the AI: email, roll numbers, internal ids,
      // timestamps, review status, or parsedFields (a duplicate of academicRecords that
      // made up most of the prompt).
      select: {
        name: true,
        resume: true,
        board: true,
        grade10: true,
        grade12: true,
        gpa: true,
        degree: true,
        summary: true,
        aiSummary: true,
        activities: true,
        achievements: true,
        strengths: true,
        growthAreas: true,
        skills: true,
        essays: {
          orderBy: { id: 'asc' },
          select: {
            title: true,
            content: true,
          },
        },
        academicRecords: {
          select: {
            standard: true,
            schoolName: true,
            board: true,
            yearOfPassing: true,
            markingScheme: true,
            obtainedPercentageOrCgpa: true,
            subjects: {
              select: {
                subject: true,
                maximumMarksOrGrade: true,
                obtainedMarksOrGrade: true,
              },
            },
          },
        },
        competitiveExams: {
          select: {
            examName: true,
            status: true,
            testDate: true,
            totalScore: true,
            rankOrPercentile: true,
            result: true,
            sectionScores: {
              select: {
                section: true,
                score: true,
              },
            },
          },
        },
      },
    });

    if (!candidate) {
      throw new HttpError(404, 'Applicant not found');
    }

    candidateName = candidate.name;

    const skillList = [
      ...jsonToStringArray(candidate.skills),
      ...jsonToStringArray(candidate.strengths),
    ];

    candidateSkills = Array.from(new Set(skillList.map((item) => item.trim()).filter(Boolean)));
    candidateProfile = {
      ...candidate,
      aiSummary: normalizeAiSummary(candidate.aiSummary),
      // Imports store a 24-hex file id when an essay is an upload, not text.
      essays: candidate.essays
        .filter(({ content }) => content.trim() && !/^[0-9a-f]{24}$/i.test(content.trim()))
        .map(({ title, content }) => ({ title, content: content.slice(0, 4_000) })),
    };

    const storedQuestions = await prisma.interviewQuestion.findMany({
      where: { candidateId: Number(input.candidateId) },
      orderBy: { createdAt: 'asc' },
    });

    // Regenerate ignores the saved set; it is replaced only after the new set succeeds.
    if (storedQuestions.length > 0 && !input.regenerate) {
      existingQuestions = storedQuestions.map((item) => {
        const dimension = VALID_DIMENSIONS.includes(item.skillEvaluated as GeneratedQuestion['dimension'])
          ? (item.skillEvaluated as GeneratedQuestion['dimension'])
          : (CATEGORY_TO_DIMENSION[item.category] || 'Depth of Thinking');

        const cognitiveType = (Array.isArray(item.tags)
          ? item.tags.find((tag) => VALID_COGNITIVE_TYPES.includes(tag as GeneratedQuestion['cognitive_type']))
          : null) as GeneratedQuestion['cognitive_type'] | null;

        return {
          id: item.id,
          expected_answer: item.expectedAnswer,
          dimension,
          anchor: item.sourceText || 'Candidate profile context',
          cognitive_type: cognitiveType || 'reflection',
          difficulty: item.difficulty as GeneratedQuestion['difficulty'],
          question: item.question,
          why_this_question: item.rationale,
        };
      });

      const lastStoredQuestion = storedQuestions[storedQuestions.length - 1];
      if (lastStoredQuestion) {
        existingGeneratedAt = lastStoredQuestion.createdAt.toISOString();
      }
    }
  }

  if (candidateSkills.length === 0) {
    const contextTokens = (input.context || '')
      .split(/[,.\n]/)
      .map((token) => token.trim())
      .filter(Boolean)
      .slice(0, desiredCount);

    candidateSkills = contextTokens.length > 0 ? contextTokens : ['problem solving', 'communication', 'ownership'];
  }

  const parsedResumeData = {
    candidateId: input.candidateId || null,
    candidateName,
    role,
    context: input.context || null,
    extractedSkills: candidateSkills,
    candidateProfile,
  };

  let questions = existingQuestions
    ? existingQuestions
    : await generateQuestionsWithGemini(
        parsedResumeData,
        desiredCount,
        interviewDurationMinutes,
        difficulty,
        input.workspaceId
      );

  if (!existingQuestions && input.candidateId) {
    questions = questions.map((item) => ({ ...item, id: buildInterviewQuestionId() }));
    const data = questions.map((item) => ({
      id: item.id!,
      candidateId: Number(input.candidateId),
      category: QUESTION_CATEGORY_MAP[item.dimension] || 'academic',
      difficulty: item.difficulty,
      question: item.question,
      skillEvaluated: item.dimension,
      rationale: item.why_this_question,
      sourceText: item.anchor,
      expectedAnswer: item.expected_answer,
      confidence: null,
      tags: [item.cognitive_type],
    }));

    if (data.length > 0) {
      const candidateId = Number(input.candidateId);
      // One writer per applicant: two people opening the questions page at once must not
      // end up with two sets. The second first-time generation reuses the saved set.
      const saved = await prisma.$transaction(async (tx) => {
        // pg_advisory_xact_lock returns void, which Prisma can't read back: select a constant instead.
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(${QUESTION_SET_LOCK}::integer, ${candidateId}::integer)`;
        if (input.regenerate) {
          await tx.interviewQuestion.deleteMany({ where: { candidateId } });
        } else if (await tx.interviewQuestion.count({ where: { candidateId } }) > 0) {
          return false;
        }
        await tx.interviewQuestion.createMany({ data });
        return true;
      });
      if (!saved) return generateInterviewQuestions({ ...input, regenerate: false });
    }
  }

  // Only the cheap rule-based score is computed before responding. The LLM-graded
  // evaluation used to block this response (a second full model call); it now runs
  // in the background for freshly generated questions and is only logged.
  const evaluationInput = {
    workspaceId: input.workspaceId,
    candidateProfile: parsedResumeData,
    generatedResponse: { questions },
  };
  const evaluation = quickEvaluateGeneratedResponse(evaluationInput);

  // Optional second AI call that grades the new set; its result is only logged, so it is off
  // by default (it costs about 40% extra per generation). Set QUESTION_QUALITY_CHECK=true to enable.
  if (!existingQuestions && process.env.QUESTION_QUALITY_CHECK === 'true') {
    void evaluateGeneratedEndpointResponse(evaluationInput)
      .then((modelEvaluation) => {
        console.log('[generateQuestions] background evaluation', {
          candidateId: input.candidateId || null,
          evaluation: modelEvaluation,
        });
      })
      .catch((error: unknown) => {
        console.error('[generateQuestions] background evaluation failed:', error);
      });
  }

  return {
    candidateId: input.candidateId || null,
    candidateName,
    role,
    interviewDurationMinutes,
    difficulty,
    questionCount: questions.length,
    questions,
    evaluation,
    generatedAt: existingGeneratedAt || new Date().toISOString(),
  };
};

