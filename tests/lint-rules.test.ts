/** @jest-environment node */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

/**
 * Comprueba las reglas de arquitectura de `eslint.config.js` pasando código de
 * ejemplo por ESLint con la configuración real del proyecto. Los archivos no
 * existen en disco: solo importa su ruta, que decide qué reglas aplican.
 */

const PROJECT_ROOT = path.resolve(__dirname, '..');
const LINT_TIMEOUT_MS = 120_000;

// ESLint corre en un proceso aparte porque carga su configuración con
// `import()`, que el entorno de Jest no admite. Un solo proceso revisa todos
// los ejemplos para no pagar el arranque una vez por caso.
const LINT_SCRIPT = `
const { ESLint } = require('eslint');
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => { input += chunk; });
process.stdin.on('end', async () => {
  const eslint = new ESLint({ cwd: process.cwd() });
  const findings = {};
  for (const [filePath, code] of Object.entries(JSON.parse(input))) {
    const [result] = await eslint.lintText(code, { filePath });
    findings[filePath] = result.messages.map(({ ruleId, message }) => ({ ruleId, message }));
  }
  process.stdout.write(JSON.stringify(findings));
});
`;

interface Finding {
  ruleId: string | null;
  message: string;
}

const SAMPLES = {
  'src/modules/catalog/ImportsReactNative.tsx': `
import { View } from 'react-native';

export const Wrapper = View;
`,
  'src/modules/catalog/ImportsReactNativeInternals.ts': `
import { Platform } from 'react-native/Libraries/Utilities/Platform';

export const isAndroid = Platform.OS === 'android';
`,
  'src/modules/catalog/ImportsNativeWind.ts': `
import { cssInterop } from 'nativewind';

export const interop = cssInterop;
`,
  'src/modules/catalog/WritesClasses.tsx': `
import { Button } from '@/ui';

export function SaveButton() {
  return <Button className="mt-4" label="Guardar" onPress={() => {}} />;
}
`,
  'src/modules/catalog/WritesContainerClasses.tsx': `
import { ScrollArea } from '@/ui';

export function List() {
  return <ScrollArea contentContainerClassName="p-4">{null}</ScrollArea>;
}
`,
  'src/modules/catalog/WritesLiteralText.tsx': `
import { Text } from '@/ui';

export function Title() {
  return <Text>Productos</Text>;
}
`,
  'src/modules/catalog/Valid.tsx': `
import { t } from '@/core/i18n';
import { Button, Stack, Text } from '@/ui';

export function SaveBar({ onSave }: { onSave: () => void }) {
  return (
    <Stack gap="sm">
      <Text>{t('common.loading')}</Text>
      <Button label={t('common.accept')} onPress={onSave} />
    </Stack>
  );
}
`,
  'src/resources/WritesClasses.tsx': `
import { Stack } from '@/ui';

export function Panel() {
  return <Stack className="p-4">{null}</Stack>;
}
`,
  'src/ui/layout/ValidPrimitive.tsx': `
import { View } from 'react-native';

export function Box() {
  return <View className="p-4" />;
}
`,
  'src/modules/sales/ImportsTauri.ts': `
import { invoke } from '@tauri-apps/api/core';

export const print = () => invoke('print');
`,
  'src/resources/LoadsTauri.ts': `
export const load = () => import('@tauri-apps/api/core');
`,
  'src/ui/layout/ReexportsTauri.ts': `
export { invoke } from '@tauri-apps/api/core';
`,
  'src/core/sync/RequiresTauri.ts': `
export const load = () => require('@tauri-apps/api/core');
`,
  'src/modules/sales/UsesTauriGlobal.ts': `
export const inside = () => '__TAURI_INTERNALS__' in globalThis;
`,
  'src/ui/layout/ReadsTauriMark.ts': `
export const inside = () => (globalThis as { isTauri?: boolean }).isTauri;
`,
  'app/tauri.tsx': `
export { invoke } from '@tauri-apps/api/core';
`,
  'src/core/desktop/ValidBridge.ts': `
export const load = () => import('@tauri-apps/api/core');
`,
  'src/modules/sales/ValidDesktop.ts': `
import { getDesktop } from '@/core/desktop';

export const version = () => getDesktop()?.shellVersion();
`,
  'app/with-logic.tsx': `
import { Text } from '@/ui';

export default function Products() {
  return <Text>{null}</Text>;
}
`,
  'app/valid.tsx': `
export { ShowcaseScreen as default } from '@/ui/showcase';
`,
} as const;

type SamplePath = keyof typeof SAMPLES;

function lintSamples(): Record<SamplePath, Finding[]> {
  const result = spawnSync(process.execPath, ['-e', LINT_SCRIPT], {
    cwd: PROJECT_ROOT,
    input: JSON.stringify(SAMPLES),
    encoding: 'utf8',
    timeout: LINT_TIMEOUT_MS,
  });
  if (result.status !== 0) {
    throw new Error(`ESLint no pudo ejecutarse (código ${result.status}): ${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}

describe('reglas de arquitectura de ESLint', () => {
  let findings: Record<SamplePath, Finding[]>;

  beforeAll(() => {
    findings = lintSamples();
  }, LINT_TIMEOUT_MS);

  const ruleIds = (file: SamplePath) => findings[file].map((finding) => finding.ruleId);

  describe('src/modules', () => {
    it('no puede importar react-native', () => {
      const [finding] = findings['src/modules/catalog/ImportsReactNative.tsx'];

      expect(finding?.ruleId).toBe('no-restricted-imports');
      expect(finding?.message).toContain('importa de @/ui');
    });

    it('no puede importar rutas internas de react-native', () => {
      expect(ruleIds('src/modules/catalog/ImportsReactNativeInternals.ts')).toEqual([
        'no-restricted-imports',
      ]);
    });

    it('no puede importar nativewind', () => {
      expect(ruleIds('src/modules/catalog/ImportsNativeWind.ts')).toEqual([
        'no-restricted-imports',
      ]);
    });

    it('no puede escribir clases de Tailwind', () => {
      const [finding] = findings['src/modules/catalog/WritesClasses.tsx'];

      expect(finding?.ruleId).toBe('no-restricted-syntax');
      expect(finding?.message).toContain('solo dentro de src/ui');
    });

    it('tampoco con las variantes `...ClassName`', () => {
      expect(ruleIds('src/modules/catalog/WritesContainerClasses.tsx')).toEqual([
        'no-restricted-syntax',
      ]);
    });

    it('no puede escribir textos a mano', () => {
      expect(ruleIds('src/modules/catalog/WritesLiteralText.tsx')).toEqual([
        'react/jsx-no-literals',
      ]);
    });

    it('acepta un módulo que solo usa @/ui y textos de i18n', () => {
      expect(findings['src/modules/catalog/Valid.tsx']).toEqual([]);
    });
  });

  it('nada fuera de src/ui puede escribir clases de Tailwind', () => {
    expect(ruleIds('src/resources/WritesClasses.tsx')).toEqual(['no-restricted-syntax']);
  });

  it('src/ui sí puede usar react-native y clases de Tailwind', () => {
    expect(findings['src/ui/layout/ValidPrimitive.tsx']).toEqual([]);
  });

  describe('el escritorio', () => {
    it.each([
      'src/modules/sales/ImportsTauri.ts',
      'src/resources/LoadsTauri.ts',
      'src/ui/layout/ReexportsTauri.ts',
      'src/core/sync/RequiresTauri.ts',
      'src/modules/sales/UsesTauriGlobal.ts',
      'src/ui/layout/ReadsTauriMark.ts',
      'app/tauri.tsx',
    ] as const)('%s no puede saltarse el puente', (file) => {
      const messages = findings[file].map((finding) => finding.message);

      expect(messages).toContainEqual(expect.stringContaining('@/core/desktop'));
    });

    it('el puente sí puede cargar Tauri', () => {
      expect(findings['src/core/desktop/ValidBridge.ts']).toEqual([]);
    });

    it('cualquiera puede usar el puente', () => {
      expect(findings['src/modules/sales/ValidDesktop.ts']).toEqual([]);
    });
  });

  describe('app/', () => {
    it('rechaza cualquier cosa que no sea reexportar una pantalla', () => {
      const file = findings['app/with-logic.tsx'];

      expect(file.length).toBeGreaterThan(0);
      expect(file.every((finding) => finding.ruleId === 'no-restricted-syntax')).toBe(true);
      expect(file[0]?.message).toContain('solo reexportan pantallas');
    });

    it('acepta una ruta que solo reexporta', () => {
      expect(findings['app/valid.tsx']).toEqual([]);
    });
  });
});
