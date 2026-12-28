/**
 * What an artifact may do. Without `allow-same-origin` it counts as a page of no site, so
 * it cannot read the app or its answers. The server sends this as a header, and the frame
 * in the page has it as an attribute, for when the header is lost on the way.
 */
export const SANDBOX =
  'allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';
