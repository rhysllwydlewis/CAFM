import {
  HUMIDITY_KINDS,
  SCALES,
  fixed,
  type Assessment,
  type Derived,
  type Explanation,
  type Investigation,
} from '@fmstead/moisture';
import styles from '../tool.module.css';

/** The simple client summary. Hidden on screen; it is the only thing printed. */
export function PrintSummary({
  investigation,
  derived,
  explanations,
  assessments,
}: {
  investigation: Investigation;
  derived: Derived;
  explanations: Explanation[];
  assessments: Assessment[];
}) {
  const kind = (k: string) => HUMIDITY_KINDS.find((x) => x.kind === k)!;
  const air = (a: Investigation['inside']) =>
    a.temperature === null && a.humidity === null
      ? 'No reading'
      : `${a.temperature === null ? 'no temperature' : `${fixed(a.temperature, 1)} °C`}, ${a.humidity === null ? 'no humidity' : `${a.humidity} ${kind(a.humidityKind).unit} ${kind(a.humidityKind).label.toLowerCase()}`}`;
  return (
    <div className={styles.printRoot}>
      <h1>{investigation.title || 'Moisture investigation summary'}</h1>
      <p>
        {[investigation.location, investigation.room, investigation.date].filter(Boolean).join(' · ')}
        {investigation.instrument ? ` · Instrument: ${investigation.instrument}` : ''}
      </p>
      {investigation.example && (
        <p>
          <strong>Illustrative example. These readings are made up and are not a real building.</strong>
        </p>
      )}
      <h2>Readings</h2>
      <table>
        <tbody>
          <tr>
            <th scope="row">Inside air</th>
            <td>{air(investigation.inside)}</td>
          </tr>
          <tr>
            <th scope="row">Outside air</th>
            <td>{air(investigation.outside)}</td>
          </tr>
          <tr>
            <th scope="row">Atmospheric pressure</th>
            <td>
              {investigation.pressureHpa === null
                ? 'Not entered: standard pressure (1,013.25 hPa) assumed'
                : `${investigation.pressureHpa} hPa`}
            </td>
          </tr>
          {investigation.surfaces
            .filter((s) => s.temperature !== null)
            .map((s) => (
              <tr key={s.id}>
                <th scope="row">{s.label}</th>
                <td>{fixed(s.temperature!, 1)} °C</td>
              </tr>
            ))}
        </tbody>
      </table>
      {derived.surfaces.some((s) => s.analysis.status === 'ok') && (
        <>
          <h2>What the surfaces are doing</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Surface</th>
                <th scope="col">Temperature</th>
                <th scope="col">Surface humidity</th>
                <th scope="col">Against the dew point</th>
              </tr>
            </thead>
            <tbody>
              {derived.surfaces.map((s) =>
                s.analysis.status === 'ok' ? (
                  <tr key={s.surface.id}>
                    <th scope="row">{s.surface.label}</th>
                    <td>{fixed(s.analysis.value.surfaceTemperature, 1)} °C</td>
                    <td>
                      {s.analysis.value.surfaceRelativeHumidity > 100
                        ? 'above 100 %'
                        : `${fixed(s.analysis.value.surfaceRelativeHumidity, 0)} %`}
                    </td>
                    <td>
                      {s.analysis.value.belowDewPoint
                        ? `${fixed(Math.abs(s.analysis.value.marginToDewPoint), 1)} K below: condensation possible`
                        : `${fixed(s.analysis.value.marginToDewPoint, 1)} K above`}
                    </td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        </>
      )}
      {explanations.length > 0 && (
        <>
          <h2>What the readings mean</h2>
          {explanations
            .filter((e) =>
              [
                'dewPoint',
                'relativeHumidity',
                'absoluteHumidity',
                'surfaceRelativeHumidity',
                'moistureExcess',
              ].includes(e.id),
            )
            .map((e) => (
              <p key={e.id}>
                <strong>
                  {e.title}: {e.value}.
                </strong>{' '}
                {e.client}
              </p>
            ))}
        </>
      )}
      {assessments.length > 0 && (
        <>
          <h2>What could be going on</h2>
          {assessments.map((a) => (
            <p key={a.id}>
              <strong>{a.title}.</strong> {a.summary}
            </p>
          ))}
        </>
      )}
      {investigation.meter.readings.length > 0 && (
        <>
          <h2>Moisture meter readings</h2>
          <p>
            Each reading is on its own scale and is not comparable with another scale. A reading on a meter scale is an
            indication, not a moisture content, unless the scale is one.
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col">Wall and visit</th>
                <th scope="col">Place</th>
                <th scope="col">Depth</th>
                <th scope="col">Scale</th>
                <th scope="col">Reading</th>
              </tr>
            </thead>
            <tbody>
              {investigation.meter.readings.slice(0, 200).map((r) => (
                <tr key={r.id}>
                  <td>
                    {investigation.meter.walls.find((w) => w.id === r.wallId)?.name},{' '}
                    {investigation.meter.visits.find((v) => v.id === r.visitId)?.label}
                  </td>
                  <td>
                    {r.xMm} mm along, {r.yMm} mm up
                  </td>
                  <td>{r.depthMm === null ? 'Surface' : `${r.depthMm} mm`}</td>
                  <td>{SCALES.find((s) => s.id === r.scale)?.label}</td>
                  <td>
                    {r.value} {SCALES.find((s) => s.id === r.scale)?.unit}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {investigation.observations && (
        <>
          <h2>Observations</h2>
          <p>{investigation.observations}</p>
        </>
      )}
      <h2>Limits of this summary</h2>
      <p>
        This summary is calculated from the readings entered, at the time they were taken. It is not a diagnosis, and a
        single set of readings does not show how conditions vary. Surface humidity is the humidity of the room air
        cooled to the surface temperature, not a measurement at the surface. Calculations follow ASHRAE Handbook,
        Fundamentals, chapter 1 and the screening method of BS EN ISO 13788; check the current edition of each. Produced
        with the FM Stead building moisture visualiser.
      </p>
    </div>
  );
}
