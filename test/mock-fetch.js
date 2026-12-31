// Nur für lokale Tests: `node -r ./test/mock-fetch.js src/server.js` beantwortet Online-Abfragen aus Fixtures.
global.fetch = require('./fixtures').mockFetch();
