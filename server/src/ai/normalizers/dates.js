/**
 * Detects ambiguous Hindi/Hinglish relative date words such as "kal" (yesterday/tomorrow)
 * and "parso" (day before yesterday / day after tomorrow).
 */
export function detectAmbiguousDate(text) {
  const input = String(text || '');

  if (/(?:^|\s)(?:kal|कल)(?=\s|$|[.,!?])/iu.test(input)) {
    return {
      isAmbiguous: true,
      term: 'kal',
      question:
        '"Kal" can mean yesterday or tomorrow. Which exact date did you mean?',
    };
  }

  if (/(?:^|\s)(?:parso|parson|परसों|परसो)(?=\s|$|[.,!?])/iu.test(input)) {
    return {
      isAmbiguous: true,
      term: 'parso',
      question:
        '"Parso" can mean the day before yesterday or the day after tomorrow. Which exact date did you mean?',
    };
  }

  return { isAmbiguous: false, term: null, question: null };
}
