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
| Logger import, timeline, PDF reports             | `packages/moisture/src/logger.ts`, `timeline.ts`, `pdf.ts`, `report.ts`            |
| Tests                                            | `packages/moisture/test/` (calculations) and `apps/web/e2e/moisture-*.spec.ts`     |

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
- Each view marks what is **calculated** and what is **illustrative** (water molecules, droplets, arrows, wall shading). Scenarios are marked as not a prediction. Warming the room air never warms a surface by itself; surfaces are changed on their own.
- No condensation rate, heat flow or moisture movement is calculated or implied.
- The evidence view never gives percentages, never forces a conclusion, and never attributes moisture to occupants.

## Moisture meter readings, wall maps and mechanisms

- **Readings** (`meter.ts`, `wall.ts`): each has a wall, a visit, a position and depth, a method (pin, non-invasive, deep probe, resistance, a sample, a humidity probe), a scale and a material. A scale is only accepted if the method gives it, and a value only if it sits on the scale. Readings are only ever compared with others on the same scale and method.
- **What a reading means**: every reading says what its scale is and what it must not be taken for (a reading of 25 % WME on masonry is not 25 % water). Only two quantities have a screening level built in, because each is published for that quantity: timber moisture content (about 20 %, from BRE guidance and BS EN 335) and in-situ relative humidity under a floor finish (75 %, BS 8203). Everything else is comparative only. No manufacturer's dry, damp or wet bands are used, because none could be verified: the page tells the user to check the instrument manual.
- **Timber equilibrium moisture content**: the Hailwood and Horrobin relation with Simpson's coefficients (USDA Wood Handbook, chapter 4), checked in the tests against the handbook's values at 21 °C. It is the long-term balance with the room air, not what any piece of timber holds now.
- **Wall map**: readings are drawn where they were taken. The colour between points is an inverse-distance estimate from measured points within a radius, drawn faint, hatched and softened (blurred, so it reads as a field and not as squares) on a textured wall face, and labelled as an estimate; places with no point near them have no colour. The vertical profile has one coloured line for each column of readings, named for where the readings really are along the wall, with gridlines and a key. Colours compare readings on one wall and scale and are not bands. There are vertical and horizontal profiles, surface against depth, a comparison between visits with an animated transition, and an optional photograph.
- **Photographs** are resized in the browser and kept in this browser's IndexedDB, not in the saved record. They go into an exported file, and only image data is accepted back from an imported one. A photograph whose wall is removed is deleted.
- **Evidence from readings** (`meter-evidence.ts`): ground-related moisture, penetrating damp, plumbing or a local leak, hygroscopic salts, residual or construction moisture, moisture from the ground at depth and interstitial condensation, each with what supports it, what weighs against it, what cannot be concluded and what would help. A pattern is described with rank correlation and simple comparisons. Ground moisture never goes above "supporting", needs a pattern, two observations that fit and a measured sample or a depth reading, and always says rising damp cannot be diagnosed from elevated low-level electronic readings alone. Observations are yes, no or not known (three-way buttons beside each, with a count of how many are answered), and not known is never read as no. Changes across visits smaller than 5 % of the spread of the readings are called steady.
- **Mechanisms** (`mechanism-scenes.ts`): sixteen animated cross-sections (surface condensation, thermal bridging, penetrating damp, ground moisture and rising damp, a bridged damp-proof course, rainwater goods, a roof leak, a plumbing leak, lateral moisture, basements, hygroscopic salts, interstitial condensation, construction moisture, trapped moisture, subfloor moisture and residual moisture), each with switches for the defects behind it. The scenes are lists of simple elements (rectangles, flows, drops, vapour, crystals, stains and labels); one renderer (`mechanisms.tsx`) draws every element in the same style as the simple view, with textured materials (brick courses, soil, plaster, slate, timber, insulation, pipes, water), a sky and a lit room around a standard building section, water vapour as molecules and liquid water as beads, flows with glow and arrowheads, and a key to the marks under the picture. Labels are drawn last so moving water never hides them. They are educational demonstrations, not to scale, and do not calculate how much water moves. What the readings say about a mechanism is shown separately beneath, labelled as evidence.

## Pictures

The guidance's air, glass, room, leak, rain and ground scenes, the painted sections behind the Mechanisms pictures, the meter's brick wall and the page's share image are generated **photographs**, made with Higgsfield's image API, in natural colours.

**They have to be right.** This is a damp tool, and a surveyor who sees damp that does not look like damp stops trusting the rest. An earlier set was stylised in the site's blue-teal palette, and it was judged wrong picture by picture: a leak that looked like a tap, a stain like smoke, rain wetting a wall with no defect, rising damp that was blue-black. So a picture is accepted only if it passes these checks, and is regenerated if it does not:

- **Colours are real.** Damp is brown and yellow, not blue. Brick is red-brown, copper is copper, slate is grey, oak is oak.
- **Each damp type shows its own signs.** A leak comes from a joint or fitting and leaves an irregular, tapering stain (not a neat circle) with a ragged edge, brown run marks below it and paint just starting to lift. Rain wets a defined patch below a defect (here a leaking downpipe joint, with a little algae and eroded mortar) while the wall around it stays dry. Rising damp is a dark lower band whose upper edge wanders up and down by several bricks (not a ruled line), with patchy white salt, flaking brick faces and crumbling mortar, and dry brick above.
- **Condensation is on the cold surface.** The glass is the same photograph twice, dry and then misted (an image edit of the dry one, so everything else is identical), and the page fades from one to the other. The room's window glass and sill are where the beads sit.
- **Everything has a cause.** The warm wall is warm because a radiator is on it; the radiator has its valve and pipes.
- **Nothing implies more than the tool says.** The guidance still labels every picture an illustration, and it does not claim a picture diagnoses anything.

**Models.** Scenes and the misted edit are from Grok Image 2.0 (`POST /xai/grok-imagine-image-2.0`, 2K, about 0.08 USD each); Qwen Image 3 and Recraft V4.1 Pro were tried, and Grok was the most reliably photographic. The brick texture is asked for as flat, evenly lit and tileable, then blended at the edges so it repeats without a visible seam.

**The Mechanisms sections** (`section-*.webp`) are repainted from the diagrams the scenes are built on, so everything a scene draws still lines up. Each scene's coordinates are turned into a flat colour reference (sky, soil, brick, plaster, slab, and so on), uploaded (`POST /files/generate-upload-url`) and passed to the edit model as `image_urls`, with a prompt that says what each colour is and to keep every boundary where it is. There are six layouts, and two of them (the standard wall and the suspended timber floor) also have a **modern cavity wall** version, chosen with a "Traditional solid wall / Modern cavity wall" switch above the picture: the roof eaves, the retained-ground wall and the basement are one picture each, and interstitial condensation, which is about a wall's layers, always shows the cavity wall. The solid version is a traditional (pre-1920s) one-brick wall; the cavity version is a modern wall. A technical viewer must find them believable, so each is built as real UK construction and checked against this list:

- a mass concrete strip footing wider than the wall, below ground (a concrete trench fill under the cavity wall)
- for the cavity wall: a facing-brick outer leaf, an empty air gap with wall ties, an insulation board against the inner leaf, an aircrete blockwork inner leaf with a plaster skin, and a DPC with a cavity tray, with the cavity filled below it
- a bituminous damp-proof course (DPC) in the wall just above ground level, which the "bridged DPC" scene's red barrier sits on
- a slab on a damp-proof membrane (DPM) on hardcore, with the membrane lapped to the DPC
- a suspended timber floor with floorboards on joists over a ventilated void, a sleeper wall, an oversite slab, and an airbrick *above* the outside ground (not below it, as the scene first had it)
- the roof as its own picture, the eaves of a pitched slate roof: slates on battens and underlay over rafters, the rafter foot on a wall plate on the brick wall, a ceiling joist with a plasterboard ceiling under glass-wool insulation, a loft space, and a cast iron gutter on a fascia (the failed-flashing switch became a blocked-gutter one, since there is no abutment to flash)
- a basement that shows the soil and wall cropped above and below, so no ground level or ceiling ends in mid-air, and a retained-ground wall with a house wall above the bank and layered soil (topsoil, subsoil, stones)
- the airbrick is a real ventilation brick through the wall into the void, above the outside ground, and the suspended floor is a joist seen along its length on wall plates, with a brick ledge and a sleeper wall, over a thin concrete oversite
- no concrete slab above timber joists, no green plaster, no features that cannot exist
- **layers at their real thickness.** The reference diagrams are drawn at one scale from real dimensions, so a 12.5 mm plasterboard or plaster skin is a thin line beside a 102.5 mm brick or a 100 mm block, not the same width. In the solid wall, 100 scene units are 215 mm (the one-brick wall); in the cavity wall they are 316 mm (brick 102.5, air gap 25, insulation 75, block 100, plasterboard 12.5). The slab is 100 mm on a 150 mm hardcore bed, the floor insulation 75 mm, the strip footing 450 mm wide and the trench fill 600 mm. The model drifts from a reference, so each painted plate is measured afterwards and remapped so the wall faces sit at x = 330 and x = 430, the floor top at y = 300 (and the other levels read off each plate, in the comments of `mechanism-scenes.ts`), which is where the scenes draw. Three things are not to scale and are said so: the DPC is thicker than a real 1 to 2 mm membrane so it can be seen, the footing's depth below ground is shortened to fit the frame,  and the height of the basement is cropped, not shown to scale. The courses of a block leaf against the brick leaf are only approximately in the real three-to-one ratio.

The scenes draw only what changes over a section: the defect, the water, the vapour and the labels.

**Files** are WebP in `apps/web/public/moisture/` (about 1.3 MB in all), plus `og.jpg`, served from the site's own origin. A scene draws the photograph (`Plate` in `scene-kit.tsx`, an `<image>` for the glass, or an `<image>` pattern for a texture) and darkens it a little, so the live parts drawn over it stay clear: molecules, drops, rain and every label and number, which come from the engine. The pins and cards are placed on the photographed landmarks, so a new picture means moving them. The photographs are hidden from assistive technology and each scene's label says what is shown.

**Saved images.** "Save this view as an image" draws an SVG from a data URL, which cannot load files, so the exporter puts each photograph inside the SVG as data first (`inlineImages` in `save-image.ts`).

**Making more.** A request is a `POST` to the model's endpoint, then polling its `status_url`; only successful requests are charged, `POST /estimate/<endpoint>` gives the price first, and the files are kept for seven days, so download them at once. Look at each result against the checks above before using it. Ask for no text, no logos and no people.

**Provenance.** These are AI-generated images of made-up rooms and walls, not photographs of a real building or a real defect, and the guidance's tag says so ("AI-generated illustration, not a real building"). The Mechanisms pictures are painted cutaway sections, not photographs, and are labelled as illustrations.

## What if

Beside the tables, a bar chart draws each surface's relative humidity as it was measured and in the scenario, on one scale, with the screening level and saturation marked, so the effect of a change on each surface is visible at a glance. It is drawn at the width it is given, with each surface's name above its bars on a phone, and carries its numbers in its description.

## The guidance and the quick check

The page is one page with two layers. At the top is the **guidance**: a few animated pictures, one heading and one short line each, that explain how condensation forms. Under it is a **Tool** switch, **Quick check | Advanced tool**, set to the quick check.

The **quick check** (`tool/quick-check.tsx`) checks one room in three readings: the room air temperature, the room relative humidity, and the temperature of one surface chosen from a list (until one is picked or typed into, the list shows the coldest surface that has a reading, so an example opens on its worst surface, and a number being typed never moves the choice). It gives a traffic-light result in plain words: **red, Condensation** (the surface is at or below the dew point), **amber, Condensation risk** (it is above the dew point but the air against it reaches the screening humidity, 80 % unless it is changed in the advanced tool) or **green, OK** (neither). The bar below is coloured the same way, so the surface marker sits in its zone. It shows the dew point, the surface and the room air on one bar (each a different pastel colour and shape, a diamond, a circle and a square, with a key under the bar, and each label on a row of its own, so they never overlap), and what would change the result (a surface temperature to stay above, or a room humidity to stay under, from the engine's own numbers). It warns that one reading is a moment and not a diagnosis, that a warning is not proof of mould, and that condensation is only one cause of damp. It writes to the same investigation as the advanced tool, so what is entered in one is in the other, and an example loaded from either fills both.

The **advanced tool** is the full tool described above: readings, every tab, meter readings, wall maps, logger data, reports and the client presentation. The choice of tool is remembered in the browser, so someone who chooses the advanced tool lands in it next time and can switch back. The guidance stays above both.

The result is announced to screen readers only when it changes between OK, risk and condensation, not on every number typed.

The guidance moves on by itself, can be paused, stepped with Back and Next or the arrow keys, or jumped around with the step markers, and stops at the last step, which takes you to the quick check or starts it from an example. It only moves on by itself while it can be seen, so it does not run, or distract, while someone is working in the tool below it.

The guidance in detail:

- **The pictures**: each is drawn in SVG from the design tokens, lit with gradients, glass highlights, soft glows and shadows, and animated with transform and opacity only so they stay smooth. A water molecule (one oxygen, two hydrogens at the real angle) stands for vapour throughout.
  1. A shaft of window light across a room, lit up with drifting molecules (`scene-air.tsx`).
  2. A glass box of air whose size is what it could hold, with the same molecules in it, a thermometer and a ring showing how full it is. The temperature swings between 10 and 24 °C and the ring falls from about 90 % to about 38 % (`scene-warm.tsx`).
  3. Room air drifting towards a cold glass while a ladder shows its humidity climbing to 100 % at the dew point, and beads form on the glass and run (`scene-dew.tsx`).
  4. A room seen into a corner, with a cold glow at the corner and window and labels on three surfaces (`scene-room.tsx`).
  5. A leak, rain and the ground each wetting a brick wall (`scene-sources.tsx`).
  6. A hand-held meter counting up to 78 on a relative scale beside four places on a wall, with a struck-through "% water" (`scene-meter.tsx`).
  `scene-kit.tsx` holds the shared gradients, filters and molecule.
- **Numbers** (`packages/moisture/src/basic.ts`): the percentages, temperatures, dew point and the status of each surface in pictures 2, 3 and 4 come from the same engine as the advanced tool, with made-up readings (20 °C and 65 % in the room). They are tested: the water does not change as it warms, humidity reaches 100 % at the dew point of about 13.2 °C, and the corner and window reveal are below the dew point while the internal wall and ceiling are not. Nothing is typed in to look right.
- **Honesty**: every step is tagged "AI-generated illustration, not a real building". The meter step says a reading compares places and is not a percentage of water. The other-sources step shows a leak, rain and ground moisture as possibilities, not as a diagnosis.
- **Pause**: Pause stops the steps moving on and holds the pictures that keep moving (drifting molecules, falling water, rain, the warm and cool cycle) still. Every looping animation is marked `data-loop`, which is what the pause rule targets. Stepping by hand while paused still shows the new step.
- **Motion**: with reduced motion nothing moves and nothing advances by itself; the pictures show their finished state. Moving on by hand is announced to screen readers, and moving on by itself is not.
- **Where**: `tool/explainer.tsx` (steps, controls, timing), `tool/quick-check.tsx` and the `tool/scene-*.tsx` files (pictures). Tests: `apps/web/e2e/moisture-simple.spec.ts`. The other moisture specs start in the advanced tool.

## Diagrams on a phone

On a phone the save, export and report buttons fold behind one "Save, export and reports" button so the page opens on the tool; on a wide screen they sit in the row. The Mechanisms picker becomes a row to swipe along, and its picture scrolls sideways at a readable size.

The room view, the condensation lab, the psychrometric chart, the wall map and the logger charts keep a minimum width and scroll sideways inside their own frame on a narrow screen, with a line saying so, instead of being squeezed until their labels are a few pixels high. Each frame can be reached and scrolled by keyboard. The humidity jars are drawn with the same glass, light and molecules as the simple view and sit three across on a phone.

## Logger data

- **Import** (`logger.ts`): a CSV file from any logger. The user says what each column is (time, inside or outside air temperature or humidity, a named surface temperature, pressure); likely columns are guessed from their names, and a column that cannot be recognised is left as "Not used". Delimiters, quotes, a byte-order mark and header lines before the data are handled. Dates are read day first unless every date in the file can only be month first; where either reading would work, the page says so and asks the user to check the first and last times. Temperatures in °F can be converted. A record can hold up to 12 channels, 20,000 readings a channel and 60,000 in all; larger files are refused with the reason, never silently cut.
- **Time** (`timezone.ts`): the import asks what the times in the file are. **Not stated** (the default) shows them as written, with no zone or clock change applied. **UTC** treats them as Coordinated Universal Time. **UK local time** applies the clock changes using the UK rules directly (British Summer Time from 01:00 UTC on the last Sunday in March to 01:00 UTC on the last Sunday in October), so they give the same answer in every browser. In a file kept in UK local time one hour repeats in October and one is missing in March: the repeated hour is kept, in the order it was logged, and is not collapsed into one reading each, and the missing hour is not mistaken for a gap in the record. A clock time that never happened is left out and counted. Readings are stored as moments, so durations across a clock change are the real elapsed time, and the choice is kept with the record and used on the page and in the PDF.
- **Timeline** (`timeline.ts`): the air state at each time is worked out with the same functions as a single reading. A gap is an interval longer than three times the channel's usual one. Nothing is estimated across a gap, durations count recorded time only, and a reading at one moment is never presented as a sustained condition. Surface humidity and "at or below the dew point" appear only when a surface was recorded. A surface temperature the user types in is a hypothetical, labelled as such, and is not drawn as a recording. Several channels that stop together are one gap in the summary and are listed per channel in the table.
- **Playback**: the room view is driven by the record, with a play button, a scrubber, a speed control and a click on any chart to move to that time. Playback is off when the device asks for less motion and the scrubber still works. "Use these readings in the investigation" asks before it replaces the readings that are there.
- **Charts** (`time-chart.tsx`): lines stop at a gap, gaps are hatched, findings are shaded, and each line has its own dash so colour is not the only cue.

## Reports and images

- **PDF reports** (`pdf.ts`, `report.ts`): a technical report (inputs, calculated air properties, surface table with fRsi, what each value means, the evidence with what supports, weighs against and cannot be concluded, meter readings with photographs and a to-scale map of each wall's measured readings, logger charts, limits) and a shorter client report in plain words. They are made in the browser with a small PDF writer (built-in Helvetica, A4, JPEG photographs, no dependency and no network request). An example is marked as illustrative on the page and in every footer. The "prepared by" name is only written if it is entered.
- **Print summary**: unchanged, uses the browser's print dialog.
- **Images** (`save-image.ts`): "Save this view as an image" saves the pictures on the current tab as one PNG with its legend, the investigation title and a footer that says if it is an example or an illustration of a mechanism. The room view's water molecules and droplets are drawn in the picture as they are at that moment (droplets in full).
- **Raw data**: readings as CSV and the full investigation as JSON, including photographs.

## Not built

- Estimated colour between readings on the wall map in the PDF reports. The report maps the measured readings only, one map for each scale on a wall at its latest visit, and nothing is estimated between the circles.
- Time zones other than UK local time and UTC.
- Saving investigations against a property or asset in the signed-in application.
