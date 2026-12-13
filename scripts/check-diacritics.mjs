// Diacritics gate: flags Serbian strings (sr.json) that contain a known
// de-diacritized form of a word whose correct spelling needs č/ć/š/ž/đ.
// The denylist is curated and meant to grow as copy is added — its job is to
// catch the well-known failure mode (e.g. "racun" instead of "račun").
import { collectStrings, localeFiles, readJson } from './lib/i18n-files.mjs';

// de-diacritized form -> correct form (extend as copy grows)
const OFFENDERS = new Map(
  Object.entries({
    racun: 'račun',
    sacuvaj: 'sačuvaj',
    otkazi: 'otkaži',
    obrisi: 'obriši',
    posalji: 'pošalji',
    ucitavanje: 'učitavanje',
    pronadi: 'pronađi',
    rezervisi: 'rezerviši',
    sifra: 'šifra',
    vise: 'više',
    zao: 'žao',
    uspesno: 'uspešno',
    greska: 'greška',
    korisnicko: 'korisničko',
  }),
);

let problems = 0;
for (const file of localeFiles('sr')) {
  for (const value of collectStrings(readJson(file))) {
    for (const word of value.toLowerCase().split(/[^\p{L}]+/u)) {
      if (OFFENDERS.has(word)) {
        console.error(
          `✗ ${file}: "${value}" — "${word}" should be "${OFFENDERS.get(word)}" (missing diacritics)`,
        );
        problems++;
      }
    }
  }
}

if (problems > 0) {
  console.error(`\nDiacritics check FAILED: ${problems} problem(s).`);
  process.exit(1);
}
console.log('✓ Serbian diacritics OK');
