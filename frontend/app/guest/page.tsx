import GuestClient from "./GuestClient";

// The owner's private guest link: /guest#<token>. Opening it gives the visitor
// their own new account (no password to type) and lands them on the owner's
// library. See guest_link.py; the page itself is all client-side because the
// token lives in the URL fragment, which the server never sees.
export default function GuestPage() {
  return <GuestClient />;
}
