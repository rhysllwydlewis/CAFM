# Building Moisture Visualiser

A free public tool at `/tools/building-moisture-visualiser`. It turns the readings a surveyor takes (air temperature and humidity, surface temperatures) into animated, scientifically accurate diagrams that can be shown to a client. No sign-up, and nothing leaves the browser.

It is separate from the CAFM application: it needs no login, reads no tenant data and shares no state with it. Later, signed-in users could save investigations against properties, assets and rooms; the investigation record (`packages/moisture/src/investigation.ts`) is a plain, versioned JSON document so it can be stored as one.

## Where things are

| Part                                             | Where                                                                             |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| Calculation engine                               | `packages/moisture/src/psychrometrics.ts`, `surface.ts`, `chart.ts`               |
| Investigation record, import and export          | `packages/moisture/src/investigation.ts`                                          |
| What can be worked out from a record             | `packages/moisture/src/derive.ts`                                                 |
| What-if scenarios                                | `packages/moisture/src/scenario.ts`                                               |
| Layered explanations                             | `packages/moisture/src/explain.ts`                                                |
| Evidence-based interpretation                    | `packages/moisture/src/interpret.ts`                                              |
| Example investigations                           | `packages/moisture/src/demos.ts`                                                  |
| The page, views and client presentation          | `apps/web/app/(marketing)/tools/building-moisture-visualiser/`                    |
| Tests                                            | `packages/moisture/test/` (calculations) and `apps/web/e2e/moisture-visualiser.spec.ts` |

The engine has no dependencies and no React, so the browser and the tests run the same code. Every plotted curve and point is computed by the same functions as the numbers.

## The calculations

- **Saturation vapour pressure** over water and over ice: the Hyland and Wexler equations as in the ASHRAE Handbook, Fundamentals (2017), chapter 1. Relative humidity is always against water, as hygrometers read it; the frost point is given separately, against ice.
- **Dew point, wet-bulb, humidity ratio, specific humidity, absolute humidity, enthalpy, specific volume, density, vapour pressure deficit**: ASHRAE chapter 1 relations for an ideal mixture of ideal gases, with no enhancement factor. These are the same equations as PsychroLib. The engine was checked against PsychroLib 1.1.1 over 0 to 45 °C and 10 to 100 % RH: wet bulb within 0.001 K, humidity ratio and vapour pressure within 0.01 %, enthalpy within 0.001 kJ/kg, and the frost point equal to PsychroLib's below-freezing dew point to 1e-8 K. Dew point itself differs below 0 °C only because PsychroLib takes saturation over ice there. A fixed sample of its values is in `packages/moisture/test/reference.test.ts`.
- **Surface relative humidity**: room vapour pressure over the saturation pressure at the surface temperature, the screening approach of BS EN ISO 13788. It is not a measurement of humidity at the surface, and not a model of heat or moisture flow.
- **Temperature factor (fRsi)**: (surface − outside) ÷ (inside − outside), reported as unreliable when inside and outside are less than 5 K apart.
- **Internal moisture excess**: absolute humidity inside minus outside, a snapshot (BS EN ISO 13788 uses monthly mean values to set humidity classes, and BS 5250 builds on that).
- Standard atmospheric pressure (1,013.25 hPa) is used when none is entered, and the page says so.

Check the current edition and scope of each standard before relying on it in a report.

## What the tests check

The engine is checked against published saturation pressures (−10 °C to 50 °C), psychrometric chart values (dew point, wet-bulb, humidity ratio, enthalpy, specific volume, absolute humidity), exact round trips (each humidity input describes the same air), the ordering dew point ≤ wet bulb ≤ dry bulb across a grid, impossible and invalid inputs being refused, and the examples in the commission (20 °C and 75 % RH gives a dew point of 15.4 °C; a 14 °C surface is below it). Every example investigation is tested to show what it says it shows. The end-to-end tests cover blank readings not being treated as zero, refused inputs, what-if, the presentation, saving, export and import, reduced motion, and accessibility (axe) at 320, 768 and 1180 px on every view.

## Honesty rules the tool keeps

- Blank is `null`, never zero. Results that cannot be worked out say what is missing.
- Each view marks what is **calculated** and what is **illustrative** (particles, droplets, arrows, wall shading). Scenarios are marked as not a prediction. Warming the room air never warms a surface by itself; surfaces are changed on their own.
- No condensation rate, heat flow or moisture movement is calculated or implied.
- The evidence view never gives percentages, never forces a conclusion, and never attributes moisture to occupants.

## Not built yet

The first pull request does not include, and the page does not show: moisture meter readings and instrument profiles, the wall moisture map with photographs, the library of animated moisture mechanisms, logger CSV import and timeline playback, the PDF report and image export. They follow in later pull requests. The print summary uses the browser's print dialog.
