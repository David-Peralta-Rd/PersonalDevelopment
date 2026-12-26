/**
 * Parser TOML ligero y sin dependencias (ESM), compartido entre navegador y Node.
 * Soporta tablas ([a], [a.b]), strings básicos/literales/multilínea, números,
 * booleanos, arreglos multilínea con comentarios y tablas en línea.
 */

export function parseToml(source) {
  const root = {};
  let currentTable = root;
  const lines = source.replace(/\r\n/g, '\n').split('\n');

  let i = 0;
  while (i < lines.length) {
    const rawLine = stripComment(lines[i]).trim();
    if (!rawLine) {
      i += 1;
      continue;
    }

    // Table header [section] or [section.sub]
    if (rawLine.startsWith('[') && !rawLine.startsWith('[[')) {
      const endIdx = rawLine.indexOf(']');
      if (endIdx !== -1) {
        const path = rawLine
          .slice(1, endIdx)
          .trim()
          .split('.')
          .map((part) => unquoteKey(part.trim()));
        currentTable = ensureTable(root, path);
      }
      i += 1;
      continue;
    }

    // Key = Value
    const eqIdx = findAssignmentIndex(rawLine);
    if (eqIdx === -1) {
      i += 1;
      continue;
    }

    const keyPath = rawLine
      .slice(0, eqIdx)
      .trim()
      .split('.')
      .map((part) => unquoteKey(part.trim()));

    let valStr = rawLine.slice(eqIdx + 1).trim();

    // Handle multi-line basic string """..."""
    if (valStr.startsWith('"""')) {
      let acc = valStr.slice(3);
      if (acc.startsWith('\n')) acc = acc.slice(1);
      while (!acc.includes('"""') && i + 1 < lines.length) {
        i += 1;
        acc += '\n' + lines[i];
      }
      const closePos = acc.indexOf('"""');
      const content = closePos !== -1 ? acc.slice(0, closePos) : acc;
      setDeepValue(currentTable, keyPath, unescapeBasicString(content.replace(/^\n/, '')));
      i += 1;
      continue;
    }

    // Handle multi-line arrays [ ... ]
    if (valStr.startsWith('[') && !isBalancedBrackets(valStr)) {
      let acc = valStr;
      while (!isBalancedBrackets(acc) && i + 1 < lines.length) {
        i += 1;
        acc += '\n' + stripComment(lines[i]).trim();
      }
      valStr = acc;
    }

    setDeepValue(currentTable, keyPath, parseValue(valStr));
    i += 1;
  }

  return root;
}

function unquoteKey(key) {
  if ((key.startsWith('"') && key.endsWith('"')) || (key.startsWith("'") && key.endsWith("'"))) {
    return key.slice(1, -1);
  }
  return key;
}

function ensureTable(root, path) {
  let target = root;
  for (const segment of path) {
    if (!target[segment] || typeof target[segment] !== 'object' || Array.isArray(target[segment])) {
      target[segment] = {};
    }
    target = target[segment];
  }
  return target;
}

function setDeepValue(table, keyPath, value) {
  let target = table;
  for (let idx = 0; idx < keyPath.length - 1; idx += 1) {
    const seg = keyPath[idx];
    if (!target[seg] || typeof target[seg] !== 'object') {
      target[seg] = {};
    }
    target = target[seg];
  }
  target[keyPath[keyPath.length - 1]] = value;
}

function findAssignmentIndex(line) {
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '=' && !inDouble && !inSingle) return i;
  }
  return -1;
}

function stripComment(line) {
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"' && !inSingle && line[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '#' && !inDouble && !inSingle) return line.slice(0, i);
  }
  return line;
}

function isBalancedBrackets(str) {
  let depth = 0;
  let inDouble = false;
  let inSingle = false;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (!inDouble && !inSingle) {
      if (ch === '[') depth += 1;
      else if (ch === ']') depth -= 1;
    }
  }
  return depth <= 0;
}

function parseValue(raw) {
  const value = raw.trim();
  if (!value) return '';

  // Basic string
  if (value.startsWith('"') && value.endsWith('"')) {
    return unescapeBasicString(value.slice(1, -1));
  }

  // Literal string
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1);
  }

  // Boolean
  if (value === 'true') return true;
  if (value === 'false') return false;

  // Array
  if (value.startsWith('[') && value.endsWith(']')) {
    const inner = value.slice(1, -1).trim();
    if (!inner) return [];
    return splitTopLevel(inner, ',')
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => parseValue(item));
  }

  // Inline table { k = v, ... }
  if (value.startsWith('{') && value.endsWith('}')) {
    const inner = value.slice(1, -1).trim();
    const obj = {};
    if (!inner) return obj;
    for (const pair of splitTopLevel(inner, ',')) {
      const trimmed = pair.trim();
      if (!trimmed) continue;
      const eq = findAssignmentIndex(trimmed);
      if (eq !== -1) {
        const k = unquoteKey(trimmed.slice(0, eq).trim());
        const v = parseValue(trimmed.slice(eq + 1).trim());
        obj[k] = v;
      }
    }
    return obj;
  }

  // Number (supports underscores as TOML digit separators)
  const numericCandidate = value.replace(/_/g, '');
  if (/^[+-]?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(numericCandidate)) {
    return Number(numericCandidate);
  }

  return value;
}

function splitTopLevel(str, delimiter) {
  const parts = [];
  let current = '';
  let bracketDepth = 0;
  let braceDepth = 0;
  let inDouble = false;
  let inSingle = false;

  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (ch === '"' && !inSingle && str[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (!inDouble && !inSingle) {
      if (ch === '[') bracketDepth += 1;
      else if (ch === ']') bracketDepth -= 1;
      else if (ch === '{') braceDepth += 1;
      else if (ch === '}') braceDepth -= 1;
      else if (ch === delimiter && bracketDepth === 0 && braceDepth === 0) {
        parts.push(current);
        current = '';
        continue;
      }
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

function unescapeBasicString(str) {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/\\r/g, '\r')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}
