'use client'

/** A page that did not load (the store did not answer, or the page failed). The layout, and so the legal footer, stays.
 *  "Try again" asks the server for the page again (a reload): no handler, no script beyond the boundary itself. */
export default function PageError() {
  return (
    <div className="mid" role="alert">
      <h1 className="h2">This page did not load. Try again.</h1>
      <a className="btn" href="">Try again</a>
    </div>
  )
}
