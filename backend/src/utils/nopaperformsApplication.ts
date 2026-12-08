import type { ParsedResume } from './parsedCandidate.js';

type Application = Record<string, unknown>;

export const noPaperFormsApplicationNumberField = {
  field: 'Application number',
  source: 'NoPaperForms',
} as const;

const academicTables = [
  { standard: '10th', prefix: 'field_76585', scoreColumn: 5, schemeColumn: 4, subjects: 'field_76595' },
  { standard: '11th', prefix: 'field_76597', scoreColumn: 5, schemeColumn: 4, subjects: 'field_76683' },
  { standard: '12th', prefix: 'field_76685', scoreColumn: 6, schemeColumn: 5, subjects: 'field_76695' },
] as const;
const class9Subjects = 'field_76583';
const predictedSubjects = 'field_76697';
const advancedPlacement = 'field_111558';

const activityTables = [
  { prefix: 'field_76733', label: 'Extracurricular' },
  { prefix: 'field_76738', label: 'Co-curricular' },
] as const;

type ExamMapping = {
  name: string;
  prefix: string;
  total: number;
  date?: number;
  rank?: number;
  sections?: ReadonlyArray<readonly [number, string]>;
};

const examTables: ExamMapping[] = [
  { name: 'JEE Main', prefix: 'field_76712', total: 6, date: 1, sections: [[3, 'Physics'], [4, 'Mathematics'], [5, 'Chemistry']] },
  { name: 'JEE Advanced', prefix: 'field_76716', total: 1, rank: 2 },
  { name: 'SAT', prefix: 'field_76706', total: 2, date: 1, sections: [[3, 'Reading and Writing'], [4, 'Mathematics']] },
  { name: 'ACT', prefix: 'field_76709', total: 2, date: 1, sections: [[3, 'Reading and Writing'], [4, 'Mathematics'], [5, 'English Grammar'], [6, 'Science Reasoning']] },
  { name: 'BITSAT', prefix: 'field_118615', total: 4, date: 3 },
  { name: 'IISER Aptitude Test', prefix: 'field_118612', total: 8, date: 3, rank: 9, sections: [[4, 'Mathematics'], [5, 'Physics'], [6, 'Biology'], [7, 'Chemistry']] },
];

// NoPaperForms returns only the answers, not the question text. The frontend
// shows each topic from these titles (see ESSAY_TOPICS in the applicant page).
const writtenFields = [
  { id: 'field_91552', title: 'Motivation essay' }, // up to 300 words
  { id: 'field_76698', title: 'Academic context' }, // optional, up to 300 words
  { id: 'field_76729', title: 'Anything else' }, // up to 150 words
] as const;

const activityRows = [1, 2, 3, 4, 5, 6, 7, 8];
const subjectRows = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const apRows = [1, 2, 3, 4, 5];
const cell = (prefix: string, column: number, row = 1) => `${prefix}_${row}_${column}`;
const cells = (prefix: string, rows: number[], columns: number[]) =>
  rows.flatMap((row) => columns.map((column) => cell(prefix, column, row)));
const technicalTopic = /\b(?:computer science|computer applications?|computer programming|informatics(?: practices)?|information technology|ict|coding|programming|robotics|electronics|web development|app development|software development|artificial intelligence|machine learning|cybersecurity|data science|game development)\b/i;

// This allowlist belongs to Plaksha's Undergraduate Application Form (18810).
// It excludes unrelated attachments and financial, health, and identity fields.
// Shortlisting checkbox on form 18810: [] when not set, [{ id, title: 'Yes' }] when shortlisted.
export const shortlistedField = 'field_120818';

export const applicationFields = [
  'lead_id', 'application_no', 'form_status', shortlistedField, 'first_name', 'last_name', 'field_76766',
  'email', 'registered_email', 'field_121674', cell('field_76685', 7),
  ...academicTables.flatMap(({ prefix, scoreColumn }) =>
    Array.from({ length: scoreColumn }, (_, i) => cell(prefix, i + 1))),
  ...[class9Subjects, ...academicTables.map((table) => table.subjects), predictedSubjects]
    .flatMap((prefix) => cells(prefix, subjectRows, [1, 2, 3])),
  ...activityTables.flatMap(({ prefix }) => cells(prefix, activityRows, [1, 2, 3, 4])),
  ...cells(advancedPlacement, apRows, [1, 2, 3]),
  ...examTables.flatMap(({ prefix, total, date, rank, sections }) =>
    [total, date, rank, ...(sections?.map(([column]) => column) ?? [])]
      .filter((column): column is number => column !== undefined)
      .map((column) => cell(prefix, column))),
  ...writtenFields.map(({ id }) => id),
];

export function readShortlisted(raw: unknown): boolean {
  const options = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : [raw];
  return options.some((option) => {
    const title = option && typeof option === 'object' ? (option as Record<string, unknown>).title : option;
    return typeof title === 'string' && title.trim().toLowerCase() === 'yes';
  });
}

function value(raw: unknown, max = Infinity): string {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  const normalized = String(raw).trim();
  return /^(?:-+|n\/?a|not applicable|null)$/i.test(normalized) ? '' : normalized.slice(0, max);
}

const isParagraphReference = (text: string) => /^[0-9a-f]{24}$/i.test(text);

export function getNoPaperFormsParagraphReferences(row: Application): string[] {
  return writtenFields.map(({ id }) => value(row[id])).filter(isParagraphReference);
}

function readSubjects(row: Application, prefix: string, predicted = false) {
  return subjectRows.flatMap((index) => {
    const subject = value(row[cell(prefix, 1, index)], 100);
    if (!subject) return [];
    const maximumMarksOrGrade = value(row[cell(prefix, 2, index)], 50);
    const score = value(row[cell(prefix, 3, index)], predicted ? 38 : 50);
    const obtainedMarksOrGrade = predicted && score ? `${score} (predicted)` : score;
    return [{ subject, maximumMarksOrGrade, obtainedMarksOrGrade }];
  });
}

export function parseNoPaperFormsApplication(row: Application, paragraphs: ReadonlyMap<string, string>) {
  const leadId = value(row.lead_id, 101);
  const email = (value(row.email, 151) || value(row.registered_email, 151)).toLowerCase();
  const sourceStatus = value(row.form_status).toLowerCase();
  const applicationStatus = sourceStatus === 'complete' ? 'completed' : sourceStatus === 'incomplete' ? 'pending' : null;
  if (!leadId || leadId.length > 100 || !applicationStatus || email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return null;
  }

  const name = (value(row.field_76766) || [value(row.first_name), value(row.last_name)].filter(Boolean).join(' ') || 'Applicant').slice(0, 100);
  const academicRecords = academicTables.flatMap(({ standard, prefix, scoreColumn, schemeColumn, subjects: subjectTable }) => {
    const schoolName = value(row[cell(prefix, 1)], 255) || (standard === '12th' ? value(row.field_121674, 255) : '');
    const board = value(row[cell(prefix, 2)], 100);
    const yearOfPassing = value(row[cell(prefix, 3)], 20);
    const markingScheme = value(row[cell(prefix, schemeColumn)], 100);
    const obtained = value(row[cell(prefix, scoreColumn)], 50);
    const predicted = standard === '12th' ? value(row[cell(prefix, 7)], 38) : '';
    const obtainedPercentageOrCgpa = obtained || (predicted ? `${predicted} (predicted)` : '');
    const subjects = readSubjects(row, subjectTable);
    if (standard === '12th') {
      const obtainedSubjects = new Set(subjects.map(({ subject }) => subject.toLowerCase()));
      subjects.push(...readSubjects(row, predictedSubjects, true)
        .filter(({ subject }) => !obtainedSubjects.has(subject.toLowerCase())));
    }
    if (!subjects.length && ![schoolName, board, yearOfPassing, markingScheme, obtainedPercentageOrCgpa].some(Boolean)) return [];
    return [{ standard, schoolName, board, yearOfPassing, markingScheme, obtainedPercentageOrCgpa, subjects }];
  });
  const grade9Subjects = readSubjects(row, class9Subjects);
  const records: ParsedResume['profile']['academicRecords'] = grade9Subjects.length
    ? [{ standard: '9th', schoolName: '', board: '', yearOfPassing: '', markingScheme: '', obtainedPercentageOrCgpa: '', subjects: grade9Subjects }, ...academicRecords]
    : academicRecords;

  const competitiveExams: ParsedResume['profile']['competitiveExams'] = examTables.flatMap(({ name: examName, prefix, total, date, rank, sections }) => {
    const totalScore = value(row[cell(prefix, total)], 50) || null;
    const rankOrPercentile = rank ? value(row[cell(prefix, rank)], 50) || null : null;
    const testDate = date ? value(row[cell(prefix, date)], 20) || null : null;
    const sectionScores = (sections ?? []).flatMap(([column, section]) => {
      const score = value(row[cell(prefix, column)], 50);
      return score ? [{ section, score }] : [];
    });
    if (!totalScore && !rankOrPercentile && !testDate && !sectionScores.length) return [];
    return [{ examName, totalScore, rankOrPercentile, testDate, sectionScores, status: null, rollNumber: null, result: null }];
  });

  const skills = new Set<string>();
  for (const record of records) {
    for (const { subject } of record.subjects) {
      if (technicalTopic.test(subject)) skills.add(`Coursework · ${subject}`);
    }
  }
  for (const index of apRows) {
    const subject = value(row[cell(advancedPlacement, 1, index)], 79);
    const testDate = value(row[cell(advancedPlacement, 2, index)], 20) || null;
    const totalScore = value(row[cell(advancedPlacement, 3, index)], 50) || null;
    if (!subject || (!testDate && !totalScore)) continue;
    competitiveExams.push({ examName: `Advanced Placement · ${subject}`, testDate, totalScore, status: null, rollNumber: null, result: null, rankOrPercentile: null, sectionScores: [] });
    if (technicalTopic.test(subject)) skills.add(`AP exam · ${subject}`);
  }

  const activities: string[] = [];
  const achievements: string[] = [];
  for (const { prefix, label } of activityTables) {
    for (const index of activityRows) {
      const activity = value(row[cell(prefix, 1, index)], 500);
      const level = value(row[cell(prefix, 2, index)], 100);
      const years = value(row[cell(prefix, 3, index)], 50);
      const achievement = value(row[cell(prefix, 4, index)], 2_000);
      const participation = [level && `Participation: ${level}`, years && `Years: ${years}`].filter(Boolean);
      if (activity) activities.push([`${label}: ${activity}`, ...participation].join(' · '));
      if (achievement) achievements.push(activity ? `${activity}: ${achievement}` : achievement);
      const topic = technicalTopic.exec(activity)?.[0] ?? technicalTopic.exec(achievement)?.[0];
      if (topic) skills.add(`Activity · ${topic}`);
    }
  }

  const essays = writtenFields.flatMap(({ id, title }) => {
    const input = value(row[id]);
    const content = isParagraphReference(input) ? value(paragraphs.get(input)) : input;
    return content ? [{ title, content }] : [];
  });
  const applicationNumber = value(row.application_no, 100);
  const class12 = academicRecords.find((record) => record.standard === '12th');
  const grade12 = class12?.obtainedPercentageOrCgpa ?? '';
  const parsed: ParsedResume = {
    profile: {
      name, email,
      board: (class12?.board || academicRecords.find((record) => record.board)?.board || '').slice(0, 50),
      grade10: academicRecords.find((record) => record.standard === '10th')?.obtainedPercentageOrCgpa ?? '',
      grade12,
      gpa: '',
      degree: '',
      summary: '',
      activities: [...new Set(activities)],
      achievements: [...new Set(achievements)],
      strengths: [],
      growthAreas: [],
      skills: [...skills],
      academicRecords: records,
      competitiveExams,
    },
    essays,
    parsedFields: applicationNumber ? [{
      ...noPaperFormsApplicationNumberField, value: applicationNumber, confidence: 'high',
    }] : [],
  };
  const shortlisted = readShortlisted(row[shortlistedField]);
  return { leadId, applicationStatus, shortlisted, parsed, identity: { name, email } } as const;
}
