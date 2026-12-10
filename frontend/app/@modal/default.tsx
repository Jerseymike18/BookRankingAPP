// The @modal slot renders nothing unless a route intercepts into it (see
// (.)add-book, (.)predict). Needed so a hard load of any page doesn't 404 the slot.
export default function Default() {
  return null;
}
