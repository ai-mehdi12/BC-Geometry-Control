import type { FormSettingAdjustmentSource } from "@/lib/form-setting-sheet"

function cell(value: number | null | undefined, digits: number) {
  if (value == null || !Number.isFinite(value)) return ""
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

export function FormSettingAdjustmentsTable({ source }: { source: FormSettingAdjustmentSource }) {
  return (
    <div className="ft-setting-adjustments">
      <p className="ft-setting-adjustments-title">F/T SETTING ADJUSTMENTS</p>
      <table className="ft-adjustment-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Direction</th>
            <th>Unit</th>
            <th>Center</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th rowSpan={2}>Setting Out</th>
            <td>Vertical Z</td>
            <td>m</td>
            <td>{cell(source.settingOutZ.center, 4)}</td>
          </tr>
          <tr>
            <td>Lateral Y</td>
            <td>m</td>
            <td>{cell(source.settingOutY.center, 4)}</td>
          </tr>
          <tr>
            <th rowSpan={2}>Site Adjustment</th>
            <td>Vertical Z</td>
            <td>mm</td>
            <td>{cell(source.siteZ.center, 3)}</td>
          </tr>
          <tr>
            <td>Lateral Y</td>
            <td>mm</td>
            <td>{cell(source.siteY.center, 3)}</td>
          </tr>
          <tr>
            <th>F/T Deflection by WC</th>
            <td>Vertical Z</td>
            <td>mm</td>
            <td>{cell(source.wetConcreteZ.center, 3)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}