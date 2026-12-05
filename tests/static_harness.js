// tests/test_static_parity.py가 호출: node tests/static_harness.js <engine-data.json>  (stdin: [{path, body}])
const fs = require('fs');
const path = require('path');
const local = require(path.join(__dirname, '..', 'static', 'local.js'));
local.init(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')));
const calls = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(calls.map((c) => local.handle(c.path, c.body))));
