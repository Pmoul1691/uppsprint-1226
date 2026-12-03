/**
 * The marketing router owns metadata for both initial HTML and navigation.
 * CRA's imported page components otherwise replace it in a client effect.
 * This island-only alias leaves CRA metadata behavior untouched.
 */
export default function HeadMetadataOwnedByRouter() {
  return null;
}
