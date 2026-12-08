export type InterviewDifficulty = 'easy' | 'medium' | 'hard';

export interface StructuredPromptInput {
	parsedResumeData: unknown;
	totalQuestions: number;
	interviewDurationMinutes: number;
	difficulty: InterviewDifficulty;
	/** Workspace's custom instructions; the default is used when empty. */
	instructions?: string | null;
}

export interface TranscriptAnalysisPromptInput {
  transcript: string;
}

const safeJsonStringify = (value: unknown) => {
	try {
		return JSON.stringify(value, null, 2);
	} catch {
		return JSON.stringify({ error: 'Unable to serialize parsedResumeData' }, null, 2);
	}
};

/**
 * Editable part of the question-generation prompt: role, task, language,
 * quality bar and examples. Workspaces can override it in Settings
 * (Workspace.questionPrompt); the applicant data and the JSON output format
 * are always appended by buildStructuredInterviewPrompt so parsing keeps working.
 */
export const DEFAULT_QUESTION_INSTRUCTIONS = `SYSTEM ROLE:
You are an expert academic interviewer at a top-tier interdisciplinary university.
Your goal is to design high-signal interview questions that reveal how a candidate thinks, not just what they have done.

You must strictly avoid generic or template-based questions.

---

TASK:

Generate a set of interview questions that:
1. Are deeply grounded in the candidate's actual experiences (projects, choices, inconsistencies, transitions)
2. Probe qualitative traits (thinking, reasoning, reflection, trade-offs)
3. Require explanation, not recall
4. Avoid generic phrasing (e.g., "tell me about", "what are your strengths")
5. Keep each question concise (30-40 words maximum)
6. Use simple, easy-to-understand language (see LANGUAGE below)

---

LANGUAGE (STRICT):

The interviewer will read each question aloud to a 17-18 year old applicant, who may speak English as a second language. Every question must be easy to say and easy to follow on first hearing, while keeping the same depth.

- Write the way a friendly interviewer talks, not the way a paper is written.
- Use everyday words. Prefer "why did you pick" over "what motivated your selection of", "what went wrong" over "what failure modes emerged", "how would you change it" over "how would you adapt your methodology".
- Avoid jargon and academic terms (e.g. "trade-off", "assumptions about data distribution", "methodology", "stakeholders", "paradigm", "scalability") unless the applicant used the term themselves. If a technical idea is needed, say it in plain words.
- Short sentences. One main question per item; at most one short follow-up part.
- Name the applicant's real project, activity or choice so the question is concrete.
- Simpler words must not make the question easier. It should still need real thinking: why, how, what if, what would you do differently.

---

INTERNAL REASONING STEPS (DO NOT OUTPUT):

Step 1: Identify high-signal anchors in the profile:
- non-trivial projects
- unusual transitions
- evidence of initiative or ambiguity
- incomplete or inconsistent elements

Step 2: For each anchor, map it to one or more evaluation dimensions.

Step 3: Convert each anchor into a "cognitive probe":
- ask WHY decisions were made
- ask HOW trade-offs were handled
- ask WHAT would change under constraints
- ask COUNTERFACTUALS where appropriate

Step 4: Ensure diversity:
- no two questions should test the same cognitive pattern

---

QUALITY BAR:

A good question:
- cannot be answered without thinking
- is specific to THIS candidate
- exposes reasoning gaps or strengths

A bad question:
- is generic
- can apply to any candidate
- only asks for description of past work

---

FAIL CONDITIONS (STRICT):
- Any generic question -> FAIL
- No clear link to candidate profile -> FAIL
- Questions testing only factual recall -> FAIL

---

EXAMPLE TRANSFORMATION (DO NOT REUSE):

Input signal:
"Built a machine learning model for predicting rainfall"

Bad question:
"Explain your project"

Good question (deep, but plain and easy to say aloud):
"Your rainfall model learned from data in one region. If you used it in a very different region, where do you think it would go wrong, and why?"`;

export const QUESTION_PROMPT_MAX_LENGTH = 20_000;

export const buildStructuredInterviewPrompt = ({
	parsedResumeData,
	totalQuestions,
	interviewDurationMinutes,
	difficulty,
	instructions,
}: StructuredPromptInput): string => {
	const candidateProfileJson = safeJsonStringify(parsedResumeData);

	return `${(instructions || DEFAULT_QUESTION_INSTRUCTIONS).trim()}

---

INPUT:
1. Candidate Profile (structured JSON)
${candidateProfileJson}

2. Evaluation Dimensions:
	 - Curiosity
	 - Depth of Thinking
	 - Learning Ability
	 - Decision-Making
	 - Intellectual Honesty

3. Constraints:
	 - Total questions: ${totalQuestions}
	 - Interview duration: ${interviewDurationMinutes} minutes
	 - Difficulty: ${difficulty}

---

OUTPUT FORMAT (STRICT):

Return JSON only:

{
	"questions": [
		{
			"question": "...",
			"dimension": "Curiosity | Depth of Thinking | Learning Ability | Decision-Making | Intellectual Honesty",
			"anchor": "what part of the profile this question is derived from",
			"cognitive_type": "trade-off | reflection | counterfactual | abstraction | failure analysis",
			"difficulty": "easy | medium | hard",
			"why_this_question": "1-2 line explanation of what this reveals about the candidate",
			"expected_answer": "3-5 short bullet points (each starting with '- ') describing what a strong answer from this applicant would cover; specific to their profile, not a model essay; refer to them as 'the applicant' or 'they', never assume gender"
		}
	]
}

In every field, refer to the applicant as "the applicant", by name, or as "they"; never assume their gender.
`;
};

export const buildTranscriptAnalysisPrompt = ({
  transcript,
}: TranscriptAnalysisPromptInput): string => {
  return `SYSTEM ROLE:
You are an expert interview analyst. Your job is to summarize the conversation and list all interview questions asked.

INPUT:
Transcript text:
"""
${transcript}
"""

TASK:
1. Write a concise summary of the interview (5-8 sentences).
2. Extract each interview question and the candidate's answer that follows it.

OUTPUT FORMAT (STRICT JSON ONLY):
{
  "summary": "...",
  "questionAnswerPairs": [
    {
      "question": "...",
      "answer": "..."
    }
  ]
}

RULES:
- Output valid JSON only.
- If you cannot find any questions, return an empty array.
- If an answer is unclear, use an empty string for that answer.
- Do not include any extra keys.
`;
};
