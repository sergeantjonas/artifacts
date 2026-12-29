/**
 * What an artifact may do. Without `allow-same-origin` it counts as a page of no site, so
 * it cannot read the app or its answers. The server sends this as a header, and the frame
 * in the page has it as an attribute, for when the header is lost on the way.
 */
export const SANDBOX =
  'allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox';

/**
 * The most that the app keeps of the `localStorage` of one artifact, in characters. A browser
 * gives the whole app 5 million, and some half of that.
 */
export const MOST_KEPT = 500_000;
