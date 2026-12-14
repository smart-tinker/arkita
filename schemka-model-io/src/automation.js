import { parseJSON, canonicalJSON } from '../../schemka-model-core/src/json.js';
import { validateAutomation } from '../../schemka-model-core/src/automation.js';
export const AUTOMATION_FILE_LIMIT = 64 * 1024;
export function readAutomation(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > AUTOMATION_FILE_LIMIT) throw Object.assign(Error('Пакет автоматизации должен быть не больше 64 KiB.'), { code: 'AUTOMATION_SIZE' });
  const stepOffsets = [];
  try {
    const manifest = parseJSON(text, {
      onRootArrayItem(key, index, offset) {
        if (key === 'steps') stepOffsets[index] = offset;
      }
    });
    return validateAutomation(manifest);
  } catch (error) {
    const offset = error.step
      ? stepOffsets[error.step - 1]
      : /at character (\d+)/.exec(error.message)?.[1];
    if (offset !== undefined) error.line = text.slice(0, Number(offset)).split(/\r\n?|\n/).length;
    throw error;
  }
}
export const serializeAutomation = value => canonicalJSON(validateAutomation(value));
export const EXAMPLE_AUTOMATION = Object.freeze({ format: 'arkita-automation', version: 1, id: 'arkita.unused-concepts', name: 'Концепты без рисунков', packageVersion: '1.0.0', description: 'Показывает элементы, не нарисованные ни в одном представлении. Только чтение.', engineVersion: 1, capabilities: ['model.read'], steps: [{ action: 'query', query: { kind: 'element', unused: true } }] });
