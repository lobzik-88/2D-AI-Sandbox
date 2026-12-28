import fs from 'fs';
import path from 'path';
import { serverEn } from './server.en';
import { st, stFor } from './server';
import { withLocale } from './index';

const CYR = /[А-Яа-яЁё]/;

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '_generated' || entry.name === 'i18n' || entry.name === 'node_modules') continue;
      walk(p, out);
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      out.push(p);
    }
  }
  return out;
}

function stripLineComment(line: string): string {
  let inS: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inS) {
      if (ch === '\\') { i++; continue; }
      if (ch === inS) inS = null;
    } else if (ch === "'" || ch === '"' || ch === '`') {
      inS = ch;
    } else if (ch === '/' && line[i + 1] === '/') {
      return line.slice(0, i);
    }
  }
  return line;
}

describe('server message dictionary (ru source text → en)', () => {
  const root = path.join(process.cwd(), 'convex');

  test('every English translation is non-empty and has no Cyrillic', () => {
    const bad: string[] = [];
    for (const [ru, en] of Object.entries(serverEn)) {
      if (!en.trim()) bad.push(`empty: ${ru}`);
      if (CYR.test(en)) bad.push(`cyrillic: ${ru} -> ${en}`);
    }
    expect(bad).toEqual([]);
  });

  test('placeholders in a translation match the Russian source', () => {
    const bad: string[] = [];
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const [ru, en] of Object.entries(serverEn)) {
      if (ph(ru) !== ph(en)) bad.push(`${ru} -> ${en}`);
    }
    expect(bad).toEqual([]);
  });

  test('every literal st()/stFor()/s() message in convex/ has a translation', () => {
    const missing: string[] = [];
    const files = walk(root);
    const re = /\b(?:st|stFor|s)\(\s*(?:lang\s*,\s*)?'((?:[^'\\\n]|\\.)*)'/g;
    for (const f of files) {
      const txt = fs.readFileSync(f, 'utf-8');
      const lines = txt.split('\n');
      for (let n = 0; n < lines.length; n++) {
        const line = stripLineComment(lines[n]);
        re.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = re.exec(line)) !== null) {
          const ru = m[1].replace(/\\'/g, "'").replace(/\\n/g, '\n');
          if (CYR.test(ru) && !Object.prototype.hasOwnProperty.call(serverEn, ru)) {
            missing.push(`${path.relative(root, f)}:${n + 1}: ${ru}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  test('st() switches with the active locale', () => {
    expect(st('Вы заняты')).toBe('Вы заняты');
    expect(withLocale('en', () => st('Вы заняты'))).toBe('You are busy');
    expect(withLocale('ru', () => stFor('en', 'Вы заняты'))).toBe('You are busy');
  });
});

describe('English world texts', () => {
  test('land, zone, city and mechanic names follow the language', async () => {
    const { landDisplayName } = await import('../aiTown/lands');
    const { zoneName } = await import('../../data/zones');
    const { cityNameOptions } = await import('../../data/cityNameOptions');
    const { mechanicLabel } = await import('../aiTown/mechanics');
    expect(landDisplayName('p1', 'ru')).not.toEqual(landDisplayName('p1', 'en'));
    expect(landDisplayName('p1', 'en')).not.toMatch(CYR);
    expect(zoneName('garden', 'en')).not.toMatch(CYR);
    expect(cityNameOptions('en')).toContain('SNT Rassvet 2D');
    expect(cityNameOptions('en')).toContain('Ozersk');
    expect(cityNameOptions('en')).toContain('Bobtown');
    expect(cityNameOptions('ru')).toContain('Бобтаун');
    expect(mechanicLabel('lands', 'en')).not.toMatch(CYR);
  });

  test('character cards exist in both languages with the same order', async () => {
    const { Descriptions, characterDescriptions } = await import('../../data/characters');
    const en = characterDescriptions('en');
    expect(en).toHaveLength(Descriptions.length);
    expect(en[0].name).toBe('Amelie');
    expect(Descriptions[0].name).toBe('Амели');
    for (const d of en) {
      expect(d.identity).not.toMatch(CYR);
      expect(d.plan).not.toMatch(CYR);
    }
  });

  test('activity descriptions and engine validation messages are English in EN worlds', async () => {
    const { activityDescription } = await import('../constants');
    expect(activityDescription(0, 'ru')).toBe('читает книгу');
    expect(activityDescription(0, 'en')).toBe('reading a book');
    const { validateAgentActions } = await import('../aiTown/agentActions');
    const perception: any = { self: { inventory: {}, gold: 0, inventoryInfo: [] }, map: { width: 10, height: 10 } };
    const res = validateAgentActions([{ type: 'eat', itemType: 'stick' } as any], perception, 'en');
    expect(res.valid).toHaveLength(0);
    expect(res.rejected[0].reason).toBe('eat: no "stick" in your pockets (or it is inedible)');
    const resRu = validateAgentActions([{ type: 'eat', itemType: 'stick' } as any], perception, 'ru');
    expect(resRu.rejected[0].reason).toContain('в карманах нет');
  });
});

describe('English prompts', () => {
  test('decision prompt switches language with world locale', async () => {
    const { buildSystemPrompt, needsHints } = await import('../aiTown/agentPrompt');
    const perception: any = {
      self: { knownRecipes: [], id: 'p:1', zoneId: 'garden', inventory: {}, equipment: [], needs: { hunger: { value: 3 } } },
      visible: { plots: [], appleTrees: [] },
      constructions: [],
      lands: [],
      shops: [],
    };
    const ru = buildSystemPrompt(perception, undefined, 'ru');
    const en = buildSystemPrompt(perception, undefined, 'en');
    expect(ru).toContain('Ты пока не знаешь ни одного рецепта.');
    expect(en).not.toMatch(CYR);
    expect(en).toContain('You do not know any recipes yet.');
    expect(en).not.toContain('Ты знаешь рецепты');
    expect(en).toContain('Return only JSON');
    expect(needsHints({ hunger: { value: 3 } }, false, 'en')[0]).not.toMatch(CYR);
    expect(needsHints({ hunger: { value: 3 } }, false, 'ru')[0]).toMatch(CYR);
    expect(needsHints({ hunger: { value: 5 } }, false, 'en')[0]).not.toMatch(CYR);
  });
});
