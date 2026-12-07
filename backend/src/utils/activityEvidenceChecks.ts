// Explicit eligibility checks for criteria where the rubric names a stage, outcome, or closed list.
// Gemini still selects the criterion and judges the rest of its requirements from the evidence.
const olympiadCode = /\b(?:IPhO|IBO|IJSO|IMO|IOI|IChO|IOAA|IESO|IOL)\b/;
const olympiadName = /\bInternational (?:Physics|Biology|Junior Science|Mathematical|Chemistry|Earth Science|Linguistics) Olympiad\b/i;
const domesticOrPrivateOlympiad = /\b(?:IOQM|INMO|INPhO|INBO|INChO|NSE[ABCPJS]?|SOF|Science Olympiad Foundation|preliminary round|qualifying round|selection camp|(?:national|school|regional|zonal|state) (?:round|stage|finals?|qualifier|training camp|team selection)|training camp)\b/i;
const outcome = /\b(?:participated|participating|participant|compet(?:e[ds]?|ing|itor)|represent(?:ed|ing)|contestant|medall?ist|medal|rank(?:ed)?|placed|winner|won|finalist|(?:first|second|third) place)\b/i;
const unearnedOutcome = /\b(?:qualifi(?:ed|er|cation)|shortlisted|selected|nominat\w*|did not (?:compete|participate)|(?:will|to) (?:compete|participate|represent))\b/i;
const internationalStage = /\b(?:world|global|international)\s+(?:finals?|finalist|round|stage|championships?|tournament|level|rank(?:ing)?)\b/i;
const domesticStage = /\b(?:india(?:n)? (?:chapter|finals?|round|qualifier)|national|regional|state|local|zonal|chapter)\s+(?:finals?|round|stage|qualifier|championships?|rank|level)|\b(?:india(?:n)? chapter|home country qualifier)\b/i;

const isfSports = /\b(?:archery|athletics|boxing|chess|fencing|gymnastics|judo|karate|swimming|taekwondo|tennis|wrestling)\b/i;
const asianJuniorSports = /\b(?:chess|squash|cycling|volleyball|table tennis|baseball|athletics|badminton)\b/i;
const kalaCategories = /\b(?:vocal(?: music)?|singing|instrumental|dance|theatre|theater|visual arts?|2d|3d|(?:traditional )?storytelling)\b/i;
const gradedArtsIssuer = /\b(?:Trinity|ABRSM|ARBSM|LCM|London College of Music)\b/i;
const gradesByCriterion: Record<string, readonly number[]> = {
  'ECA-7.3': [8], 'ECA-6.3': [7], 'ECA-5.2': [5, 6], 'ECA-4.4': [3, 4], 'ECA-3.5': [1, 2],
};

function hasRankWithin(text: string, cutoff: number) {
  const places = text.matchAll(/\b(?:rank(?:ed)?|placed|position|top)\s*(?:#\s*)?(\d{1,3})\b|\b(\d{1,3})(?:st|nd|rd|th)\s+(?:place|position)\b/gi);
  return [...places].some((place) => {
    const rank = Number(place[1] ?? place[2]);
    return rank >= 1 && rank <= cutoff;
  });
}

export function checkActivityEvidence(criterionId: string, quotes: string[]) {
  const text = quotes.join(' | ');
  if (criterionId === 'CCA-8.1') {
    // An actual contest and its outcome should be visible together. A generic word in a
    // second citation cannot promote an unrelated national round to international level.
    const hasOfficialContest = quotes.some((quote) => {
      const official = olympiadCode.test(quote) || olympiadName.test(quote) ||
        (/\bOlympiad\b/i.test(quote) && internationalStage.test(quote));
      return official && outcome.test(quote) && !domesticOrPrivateOlympiad.test(quote) && !unearnedOutcome.test(quote);
    });
    if (!hasOfficialContest) return 'international_olympiad_stage_unsubstantiated';
  }
  if (criterionId === 'CCA-8.2' || criterionId === 'CCA-8.3') {
    const namedCompetition = criterionId === 'CCA-8.2'
      ? /\b(?:WRO|World Robot Olympiad|RoboCup\s*Junior|NASA Space Apps?|Technovation)\b/i
      : /\b(?:Wharton|Diamond Challenge|Conrad Challenge)\b/i;
    if (!namedCompetition.test(text) || !internationalStage.test(text) || domesticStage.test(text) || !outcome.test(text) || unearnedOutcome.test(text)) {
      return 'global_competition_stage_unsubstantiated';
    }
  }
  if (criterionId === 'ECA-7.1') {
    if (/\bAsian Junior Championships?\b/i.test(text)) {
      if (!asianJuniorSports.test(text) || !hasRankWithin(text, 20)) return 'asian_junior_sport_or_top_20_unsubstantiated';
    } else if (/\b(?:ISF|International School Sport Federation)\b/i.test(text)) {
      if (!isfSports.test(text) || !outcome.test(text) || unearnedOutcome.test(text)) return 'isf_sport_or_participation_unsubstantiated';
    } else if (/\bWorld (?:Youth|Junior|Schools) Championships?\b/i.test(text)) {
      // The PDF ends this sports list with “etc”; the LLM assesses the named sport and championship.
      if (!outcome.test(text) || unearnedOutcome.test(text)) return 'world_junior_participation_unsubstantiated';
    } else if (!(/\bAsian Junior Chess\b/i.test(text) && /\b(?:Grandmaster|International Master)\b/i.test(text)) &&
        !(/\bFIDE\b/i.test(text) && !domesticStage.test(text) && hasRankWithin(text, 100))) {
      return 'international_sport_event_unsubstantiated';
    }
  }
  if (criterionId === 'ECA-6.2' || criterionId === 'ECA-5.1') {
    const matchingOutcome = criterionId === 'ECA-6.2'
      ? /\b(?:first|second|1st|2nd|gold|silver)\b/i : /\b(?:third|3rd|bronze|special mention)\b/i;
    if (!/\bKala Utsav\b/i.test(text) || !kalaCategories.test(text) || !matchingOutcome.test(text)) {
      return 'kala_utsav_category_or_prize_unsubstantiated';
    }
  }
  const acceptedGrades = gradesByCriterion[criterionId];
  if (acceptedGrades && gradedArtsIssuer.test(text) && !quotes.some((quote) => {
    if (!gradedArtsIssuer.test(quote)) return false;
    const grades = [...quote.matchAll(/\b(?:grade|level)\s*(\d{1,2})\b/gi)];
    return grades.length === 1 && acceptedGrades.includes(Number(grades[0]?.[1]));
  })) return 'arts_certificate_grade_unsubstantiated';
  return null;
}
