// The tests run in Node, where the engine is loaded from its file's bytes.
import { readFileSync } from 'node:fs';

import { loadCoreSync } from '../src/index.ts';

loadCoreSync(readFileSync(new URL('../wasm/usual_wasm_bg.wasm', import.meta.url)));
