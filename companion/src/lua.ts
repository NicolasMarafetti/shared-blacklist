/**
 * Lecture et écriture de fichiers Lua de données, sans jamais exécuter de
 * code : on ne comprend que les littéraux (tables, chaînes, nombres,
 * booléens, nil), c'est-à-dire ce que le jeu écrit dans les SavedVariables.
 */

export type LuaValue = null | boolean | number | string | LuaTable;
export interface LuaTable {
  /** Valeurs sans clé ({ "a", "b" }), dans l'ordre. */
  array: LuaValue[];
  /** Valeurs avec clé. Les clés numériques sont en texte (« 1 »). */
  hash: Map<string, LuaValue>;
}

export class LuaParseError extends Error {}

/** Lit « Nom = valeur » au premier niveau du fichier. */
export function parseSavedVariables(source: string): Map<string, LuaValue> {
  const p = new Parser(source);
  const result = new Map<string, LuaValue>();
  p.skip();
  while (!p.done()) {
    const name = p.identifier();
    p.skip();
    p.expect("=");
    result.set(name, p.value());
    p.skip();
    if (p.peek() === ";") {
      p.pos++;
      p.skip();
    }
  }
  return result;
}

class Parser {
  pos = 0;
  constructor(private src: string) {
    if (src.charCodeAt(0) === 0xfeff) this.pos = 1;
  }

  done(): boolean {
    return this.pos >= this.src.length;
  }

  peek(): string {
    return this.src[this.pos] ?? "";
  }

  fail(message: string): never {
    const line = this.src.slice(0, this.pos).split("\n").length;
    throw new LuaParseError(`${message} (ligne ${line})`);
  }

  expect(ch: string) {
    if (this.src[this.pos] !== ch) this.fail(`« ${ch} » attendu`);
    this.pos++;
  }

  /** Espaces et commentaires. */
  skip() {
    for (;;) {
      const m = /^\s+/.exec(this.src.slice(this.pos, this.pos + 4096));
      if (m) {
        this.pos += m[0].length;
        continue;
      }
      if (this.src.startsWith("--", this.pos)) {
        const long = /^--\[(=*)\[/.exec(this.src.slice(this.pos, this.pos + 64));
        if (long) {
          const end = this.src.indexOf("]" + long[1] + "]", this.pos);
          this.pos = end < 0 ? this.src.length : end + long[1].length + 2;
        } else {
          const end = this.src.indexOf("\n", this.pos);
          this.pos = end < 0 ? this.src.length : end + 1;
        }
        continue;
      }
      return;
    }
  }

  identifier(): string {
    const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.src.slice(this.pos, this.pos + 256));
    if (!m) this.fail("nom attendu");
    this.pos += m[0].length;
    return m[0];
  }

  value(): LuaValue {
    this.skip();
    const ch = this.peek();
    if (ch === "{") return this.table();
    if (ch === '"' || ch === "'") return this.string();
    if (ch === "[" && /^\[=*\[/.test(this.src.slice(this.pos, this.pos + 64))) return this.longString();
    if (ch === "-" || ch === "." || (ch >= "0" && ch <= "9")) return this.number();
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.src.slice(this.pos, this.pos + 16))?.[0];
    if (word === "true" || word === "false" || word === "nil") {
      this.pos += word.length;
      return word === "nil" ? null : word === "true";
    }
    this.fail("valeur attendue");
  }

  number(): number {
    const m = /^-?\s*(0[xX][0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?|inf|nan)/.exec(
      this.src.slice(this.pos, this.pos + 64),
    );
    if (!m) this.fail("nombre attendu");
    this.pos += m[0].length;
    const text = m[0].replace(/\s+/g, "");
    if (/inf/.test(text)) return text.startsWith("-") ? -Infinity : Infinity;
    if (/nan/.test(text)) return NaN;
    if (/0[xX]/.test(text)) return (text.startsWith("-") ? -1 : 1) * parseInt(text.replace("-", ""), 16);
    return Number(text);
  }

  string(): string {
    const quote = this.src[this.pos++];
    const bytes: number[] = [];
    const pushText = (text: string) => bytes.push(...Buffer.from(text, "utf8"));
    for (;;) {
      if (this.done()) this.fail("chaîne non fermée");
      const c = this.src[this.pos++];
      if (c === quote) break;
      if (c === "\n") this.fail("retour à la ligne dans une chaîne");
      if (c !== "\\") {
        // Les caractères non ASCII sont lus tels quels (UTF-8 du fichier).
        const cp = this.src.codePointAt(this.pos - 1)!;
        if (cp > 0xffff) this.pos++;
        pushText(String.fromCodePoint(cp));
        continue;
      }
      const e = this.src[this.pos++];
      const simple: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, "\\": 92, '"': 34, "'": 39, "\n": 10 };
      if (e in simple) {
        bytes.push(simple[e]);
      } else if (e >= "0" && e <= "9") {
        let digits = e;
        while (digits.length < 3 && /[0-9]/.test(this.peek())) digits += this.src[this.pos++];
        const code = Number(digits);
        if (code > 255) this.fail("échappement \\ddd trop grand");
        bytes.push(code);
      } else if (e === "x") {
        const hex = this.src.slice(this.pos, this.pos + 2);
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) this.fail("échappement \\x invalide");
        bytes.push(parseInt(hex, 16));
        this.pos += 2;
      } else if (e === "\r") {
        bytes.push(10);
        if (this.peek() === "\n") this.pos++;
      } else {
        this.fail(`échappement \\${e} inconnu`);
      }
    }
    return Buffer.from(bytes).toString("utf8");
  }

  longString(): string {
    const m = /^\[(=*)\[/.exec(this.src.slice(this.pos, this.pos + 64))!;
    const close = "]" + m[1] + "]";
    const start = this.pos + m[0].length;
    const end = this.src.indexOf(close, start);
    if (end < 0) this.fail("chaîne longue non fermée");
    this.pos = end + close.length;
    let text = this.src.slice(start, end);
    if (text.startsWith("\r\n")) text = text.slice(2);
    else if (text.startsWith("\n")) text = text.slice(1);
    return text;
  }

  table(): LuaTable {
    this.expect("{");
    const t: LuaTable = { array: [], hash: new Map() };
    for (;;) {
      this.skip();
      if (this.peek() === "}") {
        this.pos++;
        return t;
      }
      if (this.peek() === "[" && !/^\[=*\[/.test(this.src.slice(this.pos, this.pos + 64))) {
        this.pos++;
        const key = this.value();
        this.skip();
        this.expect("]");
        this.skip();
        this.expect("=");
        const value = this.value();
        if (key === null) this.fail("clé nil");
        t.hash.set(typeof key === "object" ? "[table]" : String(key), value);
      } else {
        const save = this.pos;
        const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.src.slice(this.pos, this.pos + 256))?.[0];
        if (word && !["true", "false", "nil"].includes(word)) {
          this.pos += word.length;
          this.skip();
          if (this.peek() === "=" && this.src[this.pos + 1] !== "=") {
            this.pos++;
            t.hash.set(word, this.value());
          } else {
            this.pos = save;
            t.array.push(this.value());
          }
        } else {
          t.array.push(this.value());
        }
      }
      this.skip();
      const sep = this.peek();
      if (sep === "," || sep === ";") this.pos++;
      else if (sep !== "}") this.fail("« , » ou « } » attendu");
    }
  }
}

/** Table Lua → objet ou tableau JavaScript (les tables « tableau » deviennent des tableaux). */
export function toJs(value: LuaValue): unknown {
  if (value === null || typeof value !== "object") return value;
  const numericKeys = [...value.hash.keys()].every((k) => /^\d+$/.test(k));
  if (value.hash.size === 0 || (numericKeys && value.array.length === 0)) {
    if (value.hash.size === 0) return value.array.map(toJs);
    const arr: unknown[] = [];
    for (const [k, v] of value.hash) arr[Number(k) - 1] = toJs(v);
    return arr.filter((x) => x !== undefined);
  }
  const obj: Record<string, unknown> = {};
  value.array.forEach((v, i) => (obj[String(i + 1)] = toJs(v)));
  for (const [k, v] of value.hash) obj[k] = toJs(v);
  return obj;
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

/** Chaîne Lua sûre : guillemets, antislash et caractères de contrôle échappés. */
export function luaString(text: string): string {
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else if (ch === "\n") out += "\\n";
    else if (ch === "\r") out += "\\r";
    else if (code < 32 || code === 127) out += "\\" + String(code).padStart(3, "0");
    else out += ch;
  }
  return out + '"';
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = new Set(
  "and break do else elseif end false for function goto if in local nil not or repeat return then true until while".split(" "),
);

/** Valeur JavaScript → littéral Lua (objets, tableaux, chaînes, nombres, booléens). */
export function toLua(value: unknown, indent = ""): string {
  if (value === null || value === undefined) return "nil";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "0";
    return Number.isInteger(value) ? String(value) : String(value);
  }
  if (typeof value === "string") return luaString(value);
  const inner = indent + "\t";
  if (Array.isArray(value)) {
    if (value.length === 0) return "{}";
    return "{\n" + value.map((v) => inner + toLua(v, inner) + ",\n").join("") + indent + "}";
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined && v !== null);
    if (entries.length === 0) return "{}";
    return (
      "{\n" +
      entries
        .map(([k, v]) => {
          const key = IDENT.test(k) && !RESERVED.has(k) ? k : `[${luaString(k)}]`;
          return `${inner}${key} = ${toLua(v, inner)},\n`;
        })
        .join("") +
      indent +
      "}"
    );
  }
  return "nil";
}
