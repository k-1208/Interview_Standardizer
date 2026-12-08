import assert from 'node:assert/strict';
import test from 'node:test';
import { buildActivityEvaluationPrompt, resolveActivityEvaluation } from '../dist/src/utils/activityEvaluation.js';
import { normalizeAiSummary } from '../dist/src/utils/aiSummary.js';

function assess(...entries) {
  const response = { eca: [], cca: [], reviewNotes: [] };
  const sources = entries.map(([criterionId, text, key, quote = text], index) => {
    const id = `activity-${index + 1}`;
    response[criterionId.startsWith('ECA') ? 'eca' : 'cca'].push({
      criterionId, title: `Achievement ${index + 1}`, accomplishmentKey: key ?? id,
      rationale: 'The cited result supports this criterion.', citations: [{ sourceId: id, quote }],
    });
    return { id, text };
  });
  return resolveActivityEvaluation(response, sources, null);
}

test('official international Olympiad participation and national/qualifier outcomes are distinguished', () => {
  for (const evidence of [
    'Participated in IOQM and received a qualifying score report.',
    'Participated in the SOF International Mathematics Olympiad and earned a medal.',
    'I qualified for IPhO after competing at the national finals.',
    'I was selected for an IBO training camp and had a high score.',
    'Won a gold medal at the national round of the IJSO.',
  ]) {
    const { evaluation, issues } = assess(['CCA-8.1', evidence], ['CCA-3.4', 'Participated in NSE and received an official score report.']);
    assert.equal(evaluation.cca.score, 3);
    assert.equal(issues[0].reason, 'international_olympiad_stage_unsubstantiated');
    assert.match(evaluation.reviewNotes[0], /withheld/);
  }
  const { evaluation, issues } = assess(['CCA-8.1', 'Represented India and competed at the International Physics Olympiad, earning a bronze medal.']);
  assert.equal(evaluation.cca.score, 8);
  assert.equal(evaluation.cca.maximum, 8);
  assert.equal(evaluation.eca.maximum, 7);
  assert.deepEqual(evaluation.total, { score: 8, maximum: 15 });
  assert.equal(evaluation.lowOpportunityBonus, null);
  assert.deepEqual(issues, []);
});

test('global brand names alone cannot qualify for the top CCA tier', () => {
  assert.equal(assess(['CCA-8.2', 'Represented school at the WRO India National Final.']).evaluation.cca.score, 0);
  assert.equal(assess(['CCA-8.3', 'Participated in the Wharton Global High School Investment Competition.']).evaluation.cca.score, 0);
  assert.equal(assess(['CCA-8.2', 'Competed at the WRO international final as the school robotics team captain.']).evaluation.cca.score, 8);
});

test('starred sport lists, cutoffs, Kala Utsav categories and exact certificate grades are applied', () => {
  const result = assess(
    ['ECA-7.1', 'Ranked 21 at the Asian Junior Championship in badminton.'],
    ['ECA-6.2', 'Earned first prize for vocal music at Kala Utsav.'],
    ['ECA-5.1', 'Earned third prize in an unspecified category at Kala Utsav.'],
    ['ECA-7.3', 'Completed Trinity Grade 7 in piano.'],
  );
  assert.equal(result.evaluation.eca.score, 6);
  assert.match(result.evaluation.eca.ratings[0].footnotes[0], /Kala Utsav Categories/);
  assert.deepEqual(result.issues.map(item => item.reason), [
    'asian_junior_sport_or_top_20_unsubstantiated', 'kala_utsav_category_or_prize_unsubstantiated', 'arts_certificate_grade_unsubstantiated',
  ]);
  assert.equal(assess(['ECA-7.1', 'Earned 20th place at the Asian Junior Championship in badminton.']).evaluation.eca.score, 7);
  assert.equal(assess(['ECA-7.1', 'Participated at ISF in cricket.']).evaluation.eca.score, 0);
  assert.equal(assess(['ECA-7.1', 'Participated at ISF in competitive swimming.']).evaluation.eca.score, 7);
});

test('fabricated quotes fail validation and duplicate accomplishments score once', () => {
  const invented = assess(['CCA-8.1', 'I attended a maths class last summer.', 'olympiad', 'Competed at the IPhO.']);
  assert.equal(invented.evaluation, null);
  assert.deepEqual(invented.issues, [{ domain: 'cca', criterionId: 'CCA-8.1', reason: 'quote_not_found_in_source' }]);
  const duplicate = assess(
    ['CCA-8.1', 'Competed at the IPhO and earned a silver medal.', 'ipho-result'],
    ['CCA-6.1', 'I competed in the official olympiad for physics.', 'ipho-result'],
  );
  assert.equal(duplicate.evaluation.cca.score, 8);
  assert.equal(duplicate.issues[0].reason, 'duplicate_accomplishment');
  const overlapping = assess(
    ['CCA-8.1', 'Competed at the IPhO and earned a silver medal.'],
    ['CCA-6.1', 'Competed at the IPhO and earned a silver medal.', 'different-key', 'Competed at the IPhO and earned a silver medal'],
  );
  assert.equal(overlapping.evaluation.cca.score, 8);
  assert.equal(overlapping.issues[0].reason, 'duplicate_accomplishment');
});

test('each domain scores its highest tier and lists every achievement, several per tier', () => {
  const { evaluation, issues } = assess(
    ['ECA-4.2', 'Competed in a club-level chess tournament outside school.'],
    ['ECA-6.7', 'Earned a black belt (1st Dan) from the national karate federation.'],
    ['ECA-4.1', 'Played in the CBSE interschool football league.'],
    ['ECA-2.6', 'Regular in the school athletics program.'],
    ['CCA-5.4', 'Published articles on climate data in a recognized science outlet.'],
    ['CCA-3.6', 'Took part in the school-level coding competition.'],
  );
  assert.deepEqual(issues, []);
  // Score = highest tier, not a sum.
  assert.equal(evaluation.eca.score, 6);
  assert.equal(evaluation.cca.score, 5);
  assert.deepEqual(evaluation.total, { score: 11, maximum: 15 });
  // Every achievement is kept, strongest first, including two in the same tier.
  assert.deepEqual(evaluation.eca.ratings.map(({ score }) => score), [6, 4, 4, 2]);
  assert.deepEqual(evaluation.cca.ratings.map(({ score }) => score), [5, 3]);
  assert.equal(evaluation.eca.ratings[0].title, 'Achievement 2');
});

test('an empty domain scores zero and the total still has a maximum of 15', () => {
  const { evaluation } = assess(['CCA-4.3', 'Took part in a city-level hackathon with my school team.']);
  assert.equal(evaluation.eca.score, 0);
  assert.deepEqual(evaluation.eca.ratings, []);
  assert.deepEqual(evaluation.total, { score: 4, maximum: 15 });
});

test('the prompt includes the full rubric and older assessments keep their saved narrative', () => {
  const instructions = buildActivityEvaluationPrompt();
  assert.match(instructions, /\[ECA-1\.5\]/);
  assert.match(instructions, /\[CCA-8\.1\]/);
  assert.match(instructions, /World Junior Championship/);
  assert.match(instructions, /Low Opportunity.+additional two/);
  assert.match(instructions, /highest tier reached \(ECA out of 7, CCA out of 8, combined out of 15\)/);
  assert.doesNotMatch(instructions, /subtotal 28|subtotal 35|at most one award per tier/);
  assert.deepEqual(normalizeAiSummary(JSON.stringify({ summary: 'Cached summary', activityRubric: { version: 'eca-cca-2027-v3' } })),
    { summary: 'Cached summary', keyInsights: [], growthAreas: [] });
});
