// A short list of historically famous eclipses. Pure data, no DOM.
//
// peakApprox: time of greatest eclipse in UT from NASA's Five Millennium Catalogs (their TD time minus
//   their ΔT), written like a ?t= value: Julian calendar before 1582-10-15 (see src/dates.js).
//   This site's model (astronomy-engine) puts ancient eclipses earlier than NASA: ~50 min in the
//   8th–6th centuries BC, ~6 min around AD 1000, ~0 after 1700 (see scripts/check-catalogue.mjs).
// type: 'solar' | 'lunar'. kindClaimed: what the sources say was seen at `place`.
// place: where the eclipse was (or is said to have been) observed; lat/lon in degrees (east +),
//   from the Wikipedia coordinates of that place; `approx: true` when the place itself is uncertain.
//   otherPlaces: other candidate places, reported by the check but not asserted.
// caveat: set when the place or the identification is uncertain, or the calculated path doesn't
//   clearly cover the place. scripts/check-catalogue.mjs checks every entry against the catalogue
//   and, for solar ones, against src/path.js.
// sourceUrl: main source; moreSources: others used to check the facts.

const NASA_SE = 'https://eclipse.gsfc.nasa.gov/SEhistory/SEhistory.html';
const NASA_LE = 'https://eclipse.gsfc.nasa.gov/LEhistory/LEhistory.html';

export const FAMOUS_ECLIPSES = [
  {
    id: 'assyrian-763bc',
    peakApprox: '-0762-06-15T08:14Z',
    type: 'solar',
    kindClaimed: 'total',
    title: 'Assyrian eclipse (Bur-Sagale)',
    place: { name: 'Nineveh, Assyria', lat: 36.3594, lon: 43.1528, approx: true },
    otherPlaces: [{ name: 'Assur (Ashur), the city named in the chronicle', lat: 35.4567, lon: 43.2625 }],
    text: 'An Assyrian eponym list records that "in the month Simanu an eclipse of the sun took place" in the year named after the official Bur-Sagale. Identified with this eclipse since 1867, it is one of the anchors of ancient Near Eastern chronology.',
    caveat: 'The record does not say where the eclipse was seen (the same entry mentions an insurrection in the city of Ashur, which lies south of both calculated paths). NASA\'s calculated path crosses northern Assyria with its southern limit about 50 km north of Nineveh (it would need a ΔT change of about 1σ to cover the city). This site\'s model puts Nineveh inside the path, but only because two model errors for this epoch (eclipse ~50 min early, track ~2° north) happen to cancel; that is not independent confirmation.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Assyrian_eclipse',
    moreSources: [NASA_SE, 'https://eclipse.gsfc.nasa.gov/SEhistory/SEpath/SE-0762Jun15Tpath.html'],
  },
  {
    id: 'thales-585bc',
    peakApprox: '-0584-05-28T14:22Z',
    type: 'solar',
    kindClaimed: 'total',
    title: 'Eclipse of Thales',
    place: { name: 'Halys river (Kızılırmak), central Anatolia', lat: 39.5, lon: 34.0, approx: true },
    text: 'Herodotus writes that a battle between the Lydians and the Medes stopped when "the day turned to night", an event he says Thales of Miletus had foretold. The eclipse of 28 May 585 BC is the one usually identified with it.',
    caveat: 'Herodotus names no battle site; the Halys river is an assumption of some scholars, and the point used here is a representative spot on its middle course, not a sourced location. NASA\'s path ends at sunset about 100 km south-west of this point; this site\'s model runs about 70 km north of it. Wikipedia describes the Halys as just within the error margin of the computed path.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Eclipse_of_Thales',
    moreSources: [NASA_SE, 'https://eclipse.gsfc.nasa.gov/SEhistory/SEpath/SE-0584May28Tpath.html'],
  },
  {
    id: 'constantinople-968',
    peakApprox: '0968-12-22T09:29Z',
    type: 'solar',
    kindClaimed: 'total',
    title: 'First clear description of the corona',
    place: { name: 'Constantinople', lat: 41.0125, lon: 28.98 },
    text: 'A chronicler in Constantinople gave what is regarded as the first clear description of the solar corona seen during a total eclipse.',
    sourceUrl: NASA_SE,
  },
  {
    id: 'halley-1715',
    peakApprox: '1715-05-03T09:36Z',
    type: 'solar',
    kindClaimed: 'total',
    title: "Halley's eclipse",
    place: { name: 'London', lat: 51.5072, lon: -0.1275 },
    text: 'Edmond Halley predicted the time and track of this eclipse and drew a map of the path of totality, then observed it from London and corrected the path. England still used the Julian calendar, so the date there was 22 April 1715.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Solar_eclipse_of_May_3,_1715',
    moreSources: [NASA_SE],
  },
  {
    id: 'berkowski-1851',
    peakApprox: '1851-07-28T14:34Z',
    type: 'solar',
    kindClaimed: 'total',
    title: 'First photograph of a total eclipse',
    place: { name: 'Königsberg, Prussia (now Kaliningrad)', lat: 54.7003, lon: 20.4531 },
    text: 'Julius Berkowski made the first photograph of a total solar eclipse, a daguerreotype, at the Royal Observatory in Königsberg.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Solar_eclipse_of_July_28,_1851',
    moreSources: [NASA_SE],
  },
  {
    id: 'janssen-1868',
    peakApprox: '1868-08-18T05:12Z',
    type: 'solar',
    kindClaimed: 'total',
    title: 'The eclipse that led to helium',
    place: { name: 'Guntur, India', lat: 16.3008, lon: 80.4428 },
    text: 'Observing from Guntur, Jules Janssen saw a bright yellow line in the spectrum of the solar prominences; Norman Lockyer found the same line independently. The line was later attributed to a new element, helium.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Solar_eclipse_of_August_18,_1868',
    moreSources: [NASA_SE],
  },
  {
    id: 'eddington-1919',
    peakApprox: '1919-05-29T13:09Z',
    type: 'solar',
    kindClaimed: 'total',
    title: "Eddington's test of general relativity",
    place: { name: 'Príncipe', lat: 1.6167, lon: 7.4 },
    text: 'British expeditions to the island of Príncipe and to Sobral in Brazil measured the positions of stars near the eclipsed Sun to test Einstein\'s prediction that gravity bends light. The results, announced in November 1919, agreed with Einstein.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Eddington_experiment',
    moreSources: ['https://en.wikipedia.org/wiki/Solar_eclipse_of_May_29,_1919', NASA_SE],
  },
  {
    id: 'babylon-747bc',
    peakApprox: '-0746-02-06T01:23Z',
    type: 'lunar',
    kindClaimed: 'partial',
    title: 'Earliest eclipse record from Babylon',
    place: { name: 'Babylon', lat: 32.5425, lon: 44.4211 },
    text: 'Babylonian astronomers recorded a lunar eclipse in the first year of King Nabonassar. It is the earliest eclipse record from Babylon, and Ptolemy later used the start of Nabonassar\'s reign as the epoch for his calculations.',
    caveat: 'NASA\'s table gives 6 February 747 BC; the note on the same page says 2 February. The catalogue has the eclipse on 6 February (Julian).',
    sourceUrl: NASA_LE,
  },
  {
    id: 'syracuse-413bc',
    peakApprox: '-0412-08-27T20:55Z',
    type: 'lunar',
    kindClaimed: 'total',
    title: 'Eclipse at the siege of Syracuse',
    place: { name: 'Syracuse, Sicily', lat: 37.0692, lon: 15.2875 },
    text: 'As the Athenian army prepared to sail away from Syracuse, a lunar eclipse alarmed its general Nicias, who agreed to the priests\' advice to wait another 27 days. The Syracusans then blockaded the harbour.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Sicilian_Expedition',
    moreSources: [NASA_LE],
  },
  {
    id: 'gaugamela-331bc',
    peakApprox: '-0330-09-20T18:24Z',
    type: 'lunar',
    kindClaimed: 'total',
    title: 'Eclipse before Gaugamela',
    place: { name: 'Near Gaugamela (Alexander\'s army after crossing the Tigris)', lat: 36.56, lon: 43.44, approx: true },
    text: 'A lunar eclipse occurred after Alexander the Great\'s army had crossed the Tigris, shortly before the Battle of Gaugamela on 1 October 331 BC.',
    caveat: 'The army\'s exact position on the night is not known; the battle site is used.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Battle_of_Gaugamela',
    moreSources: [NASA_LE],
  },
  {
    id: 'columbus-1504',
    peakApprox: '1504-03-01T00:42Z',
    type: 'lunar',
    kindClaimed: 'total',
    title: "Columbus's eclipse",
    place: { name: 'Saint Ann, Jamaica', lat: 18.31, lon: -77.2136 },
    text: 'Stranded in Jamaica, Christopher Columbus won the help of the local people by predicting the lunar eclipse of 29 February 1504 (local date) from Abraham Zacuto\'s astronomical tables.',
    sourceUrl: 'https://en.wikipedia.org/wiki/Christopher_Columbus',
    moreSources: [NASA_LE],
  },
];
