'use strict';
// Prüft einen Fragensatz und liefert eine Liste von Fehlermeldungen (leer = ok).
function validateSet(set) {
  const errors = [];
  if (!set || !Array.isArray(set.categories) || !set.categories.length) return ['"categories" fehlt oder ist leer'];
  set.categories.forEach((c, ci) => {
    const where = `Kategorie ${ci + 1} (${c.name || '?'})`;
    if (!c.name) errors.push(`${where}: "name" fehlt`);
    if (!Array.isArray(c.questions) || !c.questions.length) return errors.push(`${where}: keine Fragen`);
    c.questions.forEach((q, qi) => {
      const w = `${where}, Frage ${qi + 1}`;
      if (typeof q.points !== 'number') errors.push(`${w}: "points" fehlt`);
      if (!q.question) errors.push(`${w}: "question" fehlt`);
      if (q.time !== undefined && !(Number.isInteger(q.time) && q.time >= 5 && q.time <= 600)) errors.push(`${w}: "time" muss eine ganze Zahl in Sekunden sein (5–600)`);
      if (q.image !== undefined && typeof q.image !== 'string') errors.push(`${w}: "image" muss ein Pfad sein`);
      if (q.type === 'choice') {
        if (!Array.isArray(q.options) || q.options.length < 2) errors.push(`${w}: "options" braucht mind. 2 Einträge`);
        else if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)) errors.push(`${w}: "answer" muss der Index der richtigen Option sein (0 = A)`);
      } else if (q.type === 'estimate') {
        if (typeof q.answer !== 'number') errors.push(`${w}: "answer" muss eine Zahl sein`);
      } else errors.push(`${w}: "type" muss "choice" oder "estimate" sein`);
    });
  });
  return errors;
}
module.exports = { validateSet };
