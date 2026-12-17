import { DOMParser } from '@xmldom/xmldom';

export const SVG_NS = 'http://www.w3.org/2000/svg';
export const AUDIO_NS = 'urn:audio-mdct';

export class XmlError extends Error {
  constructor(message, locator) {
    super(message);
    this.name = 'XmlError';
    this.locator = locator ?? null;
  }
}

/**
 * Parse an SVG string into a DOM document.
 *
 * External declarations (DOCTYPE / ENTITY) are rejected before parsing so an
 * uploaded SVG cannot trigger entity expansion or remote fetches inside the
 * validator. The size cap mirrors the public AudioSVG decoder (2 MB).
 */
export function parseXml(source, { maxBytes = 2_000_000 } = {}) {
  if (typeof source !== 'string') throw new XmlError('Source must be a string');
  const bytes = Buffer.byteLength(source, 'utf8');
  if (bytes > maxBytes) throw new XmlError(`Document exceeds ${maxBytes} bytes (${bytes})`);
  const withoutCdata = source
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(withoutCdata)) {
    throw new XmlError('DOCTYPE and ENTITY declarations are not allowed');
  }
  try {
    // Suppress xmldom's console logging; fatal errors are still thrown below.
    const document = new DOMParser({ onError: () => {} }).parseFromString(source, 'image/svg+xml');
    const root = document?.documentElement;
    if (!root) throw new XmlError('Document has no root element');
    return document;
  } catch (error) {
    if (error instanceof XmlError) throw error;
    throw new XmlError(error.message, error.locator ?? null);
  }
}

export function isElement(node) {
  return !!node && node.nodeType === 1;
}

export function localName(node) {
  return node?.localName ?? node?.nodeName?.split(':').pop() ?? '';
}

export function namespaceOf(node) {
  return node?.namespaceURI ?? '';
}

export function childElements(node) {
  const out = [];
  if (!node?.childNodes) return out;
  for (let i = 0; i < node.childNodes.length; i++) {
    const child = node.childNodes[i];
    if (isElement(child)) out.push(child);
  }
  return out;
}

export function textOf(node) {
  return node?.textContent ?? '';
}

/** Depth-first walk over element nodes. Return false from cb to stop. */
export function walkElements(node, cb, depth = 0) {
  if (!isElement(node)) return;
  if (cb(node, depth) === false) return;
  for (const child of childElements(node)) {
    walkElements(child, cb, depth + 1);
  }
}

export function attributesOf(node) {
  const out = {};
  if (!node?.attributes) return out;
  for (let i = 0; i < node.attributes.length; i++) {
    const attr = node.attributes[i];
    out[attr.name] = attr.value;
  }
  return out;
}
