const { cpSync } = require('node:fs');
const { join } = require('node:path');

cpSync(join(__dirname, '../src/ai/knowledge'), join(__dirname, '../dist/ai/knowledge'), { recursive: true });
