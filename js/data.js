/* Demo records. Every count, visit and measurement is made up and generated the same way on each load. */
(function () {
  'use strict';

  /* ids: the table's own ID (key) and IDs that point to another table (link). */
  const TABLES = {
    header: { label: 'Survey Visits', db: 'Header', many: 'survey visits', ids: { HeaderID: 'key', LocationID: 'link' } },
    location: { label: 'Locations', db: 'luLocation', many: 'locations', ids: { LocationID: 'key' } },
    redd: { label: 'Redds', db: 'Redd', many: 'redds', fact: true, ids: { HeaderID: 'link', TaxonID: 'link' } },
    species: { label: 'Species', db: 'luSpecies', many: 'species', ids: { TaxonID: 'key' } },
    count: { label: 'Counts', db: 'Count', many: 'counts', fact: true, ids: { HeaderID: 'link', TaxonID: 'link' } },
    individual: { label: 'Individual Fish', db: 'Individual', many: 'individual fish', fact: true, ids: { HeaderID: 'link', TaxonID: 'link' } },
  };

  /* type: id | text | year | date | num.  codes: stored code to its label. */
  const FIELDS = [
    { id: 'visit', table: 'header', label: 'Survey Visit', plural: 'Survey Visits', short: 'Visits', db: 'HeaderID', type: 'id', format: 'Identifier', desc: 'One observation event in the field.' },
    { id: 'year', table: 'header', label: 'Survey Year', plural: 'Survey Years', db: 'ObsDate', type: 'year', format: 'Year', desc: 'Year the observation took place.' },
    { id: 'date', table: 'header', label: 'Observation Date', plural: 'Observation Dates', db: 'ObsDate', type: 'date', format: 'Date', desc: 'Date and time that the observation took place.' },
    { id: 'method', table: 'header', label: 'Method', plural: 'Methods', db: 'MethodCode', type: 'text', format: 'Code', from: 'luMethod', desc: 'Method used to make the observation.', codes: { FOOT: 'Foot survey', BOAT: 'Boat survey' } },
    { id: 'temp', table: 'header', label: 'Water Temperature', plural: 'Water Temperatures', db: 'WaterTemp', type: 'num', unit: '°C', digits: 1, format: 'Decimal number', units: 'Recorded with each visit (TempUnits)', desc: 'Water temperature at observation time.' },
    { id: 'flow', table: 'header', label: 'Water Flow', plural: 'Water Flows', db: 'WaterFlow', type: 'num', unit: 'cfs', digits: 1, format: 'Decimal number', units: 'Recorded with each visit (WaterFlowUnits)', desc: 'Water flow at time of observation.' },
    { id: 'vis', table: 'header', label: 'Water Visibility', plural: 'Water Visibilities', db: 'WaterVisibility', type: 'num', unit: 'm', digits: 1, format: 'Decimal number', units: 'Recorded with each visit (WaterVisibilityUnits)', desc: 'Water visibility at time of observation.' },

    { id: 'watershed', table: 'location', label: 'Watershed', plural: 'Watersheds', db: 'GeoArea', type: 'text', format: 'Text', desc: 'Name of the watershed where the location is.' },
    { id: 'stream', table: 'location', label: 'Stream', plural: 'Streams', db: 'GeoUnit', type: 'text', format: 'Text', desc: 'Name of the stream where the location is.' },
    { id: 'loc', table: 'location', label: 'Location Code', plural: 'Location Codes', db: 'LocationCode', type: 'text', format: 'Text', desc: 'Project specific code for the location.' },

    { id: 'redd', table: 'redd', label: 'Redd', plural: 'Redds', db: 'ReddID', type: 'id', format: 'Identifier', desc: 'A salmon or steelhead nest found during a survey visit.' },
    { id: 'obs', table: 'redd', label: 'Observer', plural: 'Observers', db: 'ObsEventCode', type: 'text', format: 'Code', from: 'luObsEvent', desc: 'Code for double dependent-observer detection method.', codes: { A: '1st observer', B: '2nd observer', C: 'Both observers' } },
    { id: 'age', table: 'redd', label: 'Redd Age', plural: 'Redd Ages', db: 'AgeCode', type: 'text', format: 'Code', from: 'luReddAge', desc: 'Estimated age of the fish redd.', codes: { 1: 'New', 2: 'Measurable', 3: 'Visible', 4: 'Faded' } },
    { id: 'plen', table: 'redd', label: 'Pot Length', plural: 'Pot Lengths', db: 'PotLength', type: 'num', unit: 'm', digits: 2, format: 'Decimal number', units: 'Recorded with each redd (MeasUnits)', desc: 'Pot length of the fish redd.' },
    { id: 'pwid', table: 'redd', label: 'Pot Width', plural: 'Pot Widths', db: 'PotWidth', type: 'num', unit: 'm', digits: 2, format: 'Decimal number', units: 'Recorded with each redd (MeasUnits)', desc: 'Pot width of the fish redd.' },

    { id: 'common', table: 'species', label: 'Common Name', plural: 'Species', db: 'CommonName', type: 'text', format: 'Text', desc: 'Common name for the species.' },
    { id: 'sci', table: 'species', label: 'Scientific Name', plural: 'Scientific Names', db: 'Scientific', type: 'text', format: 'Text', desc: 'Scientific name for the species.' },

    { id: 'fish', table: 'count', label: 'Fish Counted', plural: 'Fish Counted', db: 'Count', type: 'num', digits: 0, sum: true, format: 'Whole number', desc: 'Actual or estimated number of individuals counted.' },
    { id: 'cstage', table: 'count', label: 'Life Stage', plural: 'Life Stages', db: 'Stage', type: 'text', format: 'Code', from: 'luStage', desc: 'Life stage of the fish counted.', codes: { ADULT: 'Adult', JACK: 'Jack' } },

    { id: 'ind', table: 'individual', label: 'Individual', plural: 'Individual Fish', db: 'IndividualID', type: 'id', format: 'Identifier', desc: 'One fish sampled in hand.' },
    { id: 'len', table: 'individual', label: 'Length', plural: 'Lengths', db: 'Length', type: 'num', unit: 'cm', digits: 1, format: 'Decimal number', units: 'Recorded with each fish (LengthUnits)', desc: 'Length of the fish.' },
    { id: 'sex', table: 'individual', label: 'Sex', plural: 'Sexes', db: 'Sex', type: 'text', format: 'Code', desc: 'Sex of the fish.', codes: { F: 'Female', M: 'Male', U: 'Unknown' } },
  ];

  const GROUPS = ['header', 'location', 'redd', 'species', 'count', 'individual'];

  const N = null;
  const FIRST_YEAR = 2015;
  const STREAMS = [
    ['Albion River', 'ALB', 0, [11, 16, 8, 13, 19, 14, 9, 21, 17, 26]],
    ['Big River', 'BIG', 0, [27, 35, 18, 22, 29, 31, 24, N, 38, 45]],
    ['Big Salmon Creek', 'BSC', 0, [4, 7, 0, 3, 9, 6, 0, 8, 5, 11]],
    ['Caspar Creek', 'CAS', 0, [15, 21, 10, 14, 24, 19, 12, 23, 16, 28]],
    ['Cottaneva Creek', 'COT', 0, [3, 6, 2, 4, 8, 5, 1, 7, N, 10]],
    ['Garcia River', 'GAR', 0, [N, 5, 3, 2, 6, 4, 2, 7, N, 9]],
    ['Gualala River', 'GUA', 1, [2, 3, 0, 1, 4, N, 0, 3, 2, 5]],
    ['Hare Creek', 'HAR', 0, [7, 9, 4, 6, 11, 8, 5, 10, 0, 13]],
    ['Lagunitas Creek', 'LAG', 3, [42, 57, 31, 38, 54, 49, 36, 61, 45, 70]],
    ['Little River', 'LIT', 0, [2, 4, 0, 3, 5, 3, 0, 6, 4, 7]],
    ['Navarro River', 'NAV', 0, [18, 25, 12, 17, 28, 22, 15, 29, 24, 36]],
    ['Noyo River', 'NOY', 0, [38, 52, 26, 34, 49, 47, 33, 58, 41, 66]],
    ['Olema Creek', 'OLE', 3, [9, 14, 6, 8, 15, 12, 7, 16, 11, 20]],
    ['Pudding Creek', 'PUD', 0, [31, 42, 22, 29, 46, 39, 27, 44, 35, 52]],
    ['Redwood Creek', 'RED', 3, [5, 8, 3, 4, 10, 7, 0, 9, 6, 12]],
    ['Russian River', 'RUS', 2, [21, 30, 14, 19, 33, 26, 17, 35, 27, 43]],
    ['Ten Mile River', 'TEN', 0, [N, 33, 15, 20, 31, 28, 18, N, 30, 41]],
    ['Usal Creek', 'USA', 0, [8, 12, 5, 7, 14, 10, 6, 13, 9, 17]],
    ['Wages Creek', 'WAG', 0, [1, 3, 0, 2, 4, 2, 0, 5, 3, 6]],
  ];
  const WATERSHEDS = ['Big-Navarro-Garcia', 'Gualala-Salmon', 'Russian', 'Tomales-Drake Bays'];
  const CHINOOK = new Set(['Big River', 'Gualala River', 'Navarro River', 'Noyo River', 'Russian River', 'Ten Mile River']);
  const SPECIES = {
    coho: { common: 'Coho Salmon', sci: 'Oncorhynchus kisutch' },
    chinook: { common: 'Chinook Salmon', sci: 'Oncorhynchus tshawytscha' },
    steelhead: { common: 'Steelhead', sci: 'Oncorhynchus mykiss' },
  };

  let seed = 20261229;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a, b, d) => +(a + rand() * (b - a)).toFixed(d);
  const pad = (n, w) => String(n).padStart(w, '0');

  const visits = [];
  let reddNo = 0;
  let fishNo = 0;
  let countNo = 0;

  STREAMS.forEach(([stream, code, shed, counts], i) => {
    const reaches = 2 + (i % 3);
    const base = 9 + ((i * 13) % 28) / 10;
    for (let j = -3; j < counts.length; j++) {
      const coho = j < 0 ? Math.round((counts[j + 4] || 0) * 0.8) : counts[j];
      if (coho === null) continue;
      const year = FIRST_YEAR + j;
      const n = 4 + (((i * 7 + j * 5) % 9) + 9) % 9;
      const mine = [];
      for (let k = 0; k < n; k++) {
        const early = k < n / 2;
        const slot = early ? k : k - Math.ceil(n / 2);
        const day = early ? 4 + slot * 8 : 6 + slot * 8;
        const d = new Date(Date.UTC(year, early ? 0 : 10, day));
        const v = {
          id: 'V' + pad(visits.length + 1, 5),
          visit: 'V' + pad(visits.length + 1, 5),
          year,
          date: d.toISOString().slice(0, 10),
          method: CHINOOK.has(stream) && k % 4 === 3 ? 'BOAT' : 'FOOT',
          temp: +(base + (k - (n - 1) / 2) * 0.3).toFixed(2),
          flow: between(8, 140, 1),
          vis: between(0.4, 2.6, 1),
          watershed: WATERSHEDS[shed],
          stream,
          loc: code + '-' + pad((k % reaches) + 1, 2),
          redd: [], count: [], individual: [],
        };
        mine.push(v);
        visits.push(v);
      }
      const addRedds = (species, total) => {
        for (let r = 0; r < total; r++) {
          /* The first visit of a season never has a redd, so some visits always have none. */
          const v = mine[1 + Math.floor(rand() * (n - 1))];
          const o = rand();
          const id = 'R' + pad(++reddNo, 5);
          v.redd.push({
            id, redd: id, species: SPECIES[species] || null,
            obs: o < 0.3 ? 'A' : o < 0.52 ? 'B' : 'C',
            age: String(1 + Math.floor(rand() * rand() * 4)),
            plen: between(0.7, 2.4, 2), pwid: between(0.5, 1.6, 2),
          });
        }
      };
      addRedds('coho', coho);
      addRedds('steelhead', Math.round(coho * 0.6) + 2);
      if (CHINOOK.has(stream)) addRedds('chinook', Math.round(coho * 0.35));
      addRedds('unknown', Math.floor(coho / 20));

      mine.forEach((v, k) => {
        if (!k) return;
        ['coho', 'steelhead'].concat(CHINOOK.has(stream) ? ['chinook'] : []).forEach((s) => {
          ['ADULT', 'JACK'].forEach((stage) => {
            const c = Math.floor(rand() * (stage === 'ADULT' ? 2 + coho / 4 : 2));
            if (c) v.count.push({ id: 'C' + ++countNo, species: SPECIES[s], cstage: stage, fish: c });
          });
          if (rand() < 0.35) {
            const id = 'F' + pad(++fishNo, 5);
            const x = rand();
            v.individual.push({ id, ind: id, species: SPECIES[s], len: between(48, 82, 1), sex: x < 0.47 ? 'F' : x < 0.95 ? 'M' : 'U' });
          }
        });
      });
    }
  });

  window.CMP = { TABLES, FIELDS, GROUPS, visits, field: Object.fromEntries(FIELDS.map((f) => [f.id, f])) };
})();
