import type { Product } from '@/lib/frrata'
import { Icon } from './icons'

/** "Size guide" beside the sizes, and the sheet it opens (a popover: Escape or Close shuts it, the size stays picked).
 *  Only what the API gives: its columns and rows (centimetres), how to measure as text, the model line. No chart, no link. */
export function SizeGuideButton({ chart }: { chart: Product['sizeChart'] }) {
  if (!chart || !chart.rows.length) return null
  return <button type="button" className="sgb" popoverTarget="sg"><Icon name="ruler" size={20} />Size guide</button>
}

export function SizeGuide({ chart, model }: { chart: Product['sizeChart']; model: Product['model'] }) {
  if (!chart || !chart.rows.length) return null
  return (
    <div id="sg" popover="auto" className="sgpop" aria-label="Size guide">
      <div className="dr-h">
        <span className="ti">Size guide</span>
        <button type="button" className="ib" popoverTarget="sg" popoverTargetAction="hide" aria-label="Close"><Icon name="close" /></button>
      </div>
      <div className="sgb-body">
        <p className="mut">Measurements in cm.</p>
        <div className="tw">
          <table>
            <thead><tr><th scope="col">Size</th>{chart.columns.map((c) => <th scope="col" key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {chart.rows.map((r) => (
                <tr key={r.size} className={model && model.size === r.size ? 'me' : undefined}>
                  <th scope="row">{r.size}</th>{r.values.map((v, i) => <td key={i}>{v ?? '–'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {chart.howToMeasure ? <><h3>How to measure</h3><p className="how">{chart.howToMeasure}</p></> : null}
        {model ? <p className="mut">The model is {model.height} and wears {model.size}.</p> : null}
      </div>
    </div>
  )
}
