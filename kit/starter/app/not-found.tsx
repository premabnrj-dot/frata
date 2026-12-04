import Link from 'next/link'

/** An address with nothing at it (a product or collection the store does not have answers here too). */
export default function NotFound() {
  return (
    <div className="mid">
      <p className="big" aria-hidden="true">404</p>
      <h1 className="h2">Page not found</h1>
      <Link className="btn" href="/" prefetch={false}>Back to home</Link>
    </div>
  )
}
