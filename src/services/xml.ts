/**
 * @fileoverview The one configured XML parser, and the few reads both upstream clients need.
 * @module services/xml
 */

import { serializationError } from '@cyanheads/mcp-ts-core/errors';
import { XMLParser } from 'fast-xml-parser';

/** An element with attributes or children. One that holds only text arrives as that text, an empty one as `''`. */
export interface XmlElement {
  readonly [name: string]: XmlNode | readonly XmlNode[] | undefined;
}

/** Read it through `childList`, `textOf` and `attributeOf`, which accept every form a node takes. */
export type XmlNode = string | XmlElement;

const ATTRIBUTE_PREFIX = '@';
const TEXT_KEY = '#text';

/**
 * Codes, versions and section names are attributes in these documents, and the library drops
 * attributes by default. Codes such as `004` and `1.10` must stay text. `htmlEntities` is what makes
 * the library decode numeric references; character data is left as written either way.
 */
const parser = new XMLParser({
  attributeNamePrefix: ATTRIBUTE_PREFIX,
  htmlEntities: true,
  ignoreAttributes: false,
  parseAttributeValue: false,
  parseTagValue: false,
  removeNSPrefix: true,
  textNodeName: TEXT_KEY,
});

/**
 * Parses a complete document whose root element is `root`, named without its namespace prefix, and
 * returns that element.
 *
 * @throws {McpError} `SerializationError` for any other root, an HTML page or plain text among them,
 *   and for a body cut off before the root closes. The library itself accepts both without a word.
 */
export function parseXml(xml: string, root: string): XmlElement {
  // The full name, prefix included: `mes:Structure` documents hold `structure:Structure` elements.
  const opened = /<([\p{L}_][^\s/>]*)/u.exec(xml)?.[1];
  if (opened === undefined || !xml.trimEnd().endsWith(`</${opened}>`)) {
    throw serializationError(`The ${root} document does not end by closing its root element.`);
  }
  const [element, ...others] = childList(parser.parse(xml), root);
  if (typeof element !== 'object' || others.length > 0) {
    throw serializationError(`The document has no single ${root} root element.`);
  }
  return element;
}

/** The children called `name`, in document order. A lone child, which the parser does not wrap, becomes a list of one. */
export function childList(parent: XmlNode | undefined, name: string): readonly XmlNode[] {
  if (parent === undefined || typeof parent === 'string') return [];
  const found = parent[name];
  if (found === undefined) return [];
  return isList(found) ? found : [found];
}

/** The element's own text, `''` when it has none. */
export function textOf(node: XmlNode | undefined): string {
  if (typeof node === 'string') return node;
  const text = node?.[TEXT_KEY];
  return typeof text === 'string' ? text : '';
}

/** An attribute by its name without a namespace prefix, so `xml:lang` is `lang`. */
export function attributeOf(node: XmlNode | undefined, name: string): string | undefined {
  if (node === undefined || typeof node === 'string') return;
  const value = node[`${ATTRIBUTE_PREFIX}${name}`];
  return typeof value === 'string' ? value : undefined;
}

/** `Array.isArray` does not narrow a union that holds a readonly array. */
function isList(value: XmlNode | readonly XmlNode[]): value is readonly XmlNode[] {
  return Array.isArray(value);
}
