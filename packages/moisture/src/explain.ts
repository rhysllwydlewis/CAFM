/**
 * Layered explanations of the calculated metrics, written from the actual readings so they say what this room's
 * numbers mean, not what the word means in general. Three voices: the technical definition and its limits, what it
 * means during an investigation, and a plain sentence that can be read out to a client.
 */
import type { Derived } from './derive';
import { fixed, percent, temp } from './format';
import type { Investigation } from './investigation';

export interface Explanation {
  id: string;
  title: string;
  /** The headline number, formatted with its unit. */
  value: string;
  technical: string;
  practical: string;
  client: string;
}

export function explanations(inv: Investigation, d: Derived): Explanation[] {
  const out: Explanation[] = [];
  if (d.inside.status === 'ok') {
    const a = d.inside.value;
    const standard = d.pressure.assumed
      ? ' Standard atmospheric pressure (1,013.25 hPa) was assumed because none was entered.'
      : '';
    out.push({
      id: 'dewPoint',
      title: 'Dew point',
      value: temp(a.dewPoint),
      technical: `The temperature at which this air would reach saturation if it were cooled with its water content and pressure unchanged. It is calculated from the vapour pressure with the Hyland and Wexler equations used by ASHRAE.${standard} Below 0 °C the frost point (against ice) is a little different from the dew point (against supercooled water).`,
      practical: `Surfaces at or below ${temp(a.dewPoint)} can have condensation form on them under these conditions. It is the figure to compare each surface temperature against. It describes the moment of the reading: it does not show that condensation has happened or will keep happening.`,
      client: `If a wall or window is colder than about ${temp(a.dewPoint)}, water from the air around it can start to settle on it as droplets.`,
    });
    out.push({
      id: 'relativeHumidity',
      title: 'Relative humidity',
      value: percent(a.relativeHumidity),
      technical: `The water vapour pressure as a percentage of the saturation vapour pressure at the same temperature (${fixed(a.vapourPressure, 0)} Pa of ${fixed(a.saturationPressure, 0)} Pa). It is not the amount of water in the air: the same amount of water gives a different percentage at a different temperature.`,
      practical: `Relative humidity changes whenever the temperature changes, even if no water is added or removed. Compare rooms and times using the dew point, vapour pressure or absolute humidity, and use relative humidity to say how close the air is to its limit at this temperature.`,
      client: `The air is holding ${percent(a.relativeHumidity)} of the water it could hold at ${temp(a.dryBulb)}. Warm air can hold more, so the same water in cooler air would feel damper.`,
    });
    out.push({
      id: 'absoluteHumidity',
      title: 'Absolute humidity',
      value: `${fixed(a.absoluteHumidity, 1)} g/m³`,
      technical: `The mass of water vapour in each cubic metre of air (vapour density), from the vapour pressure and temperature with the ideal gas law. At saturation this air would hold ${fixed(a.saturationAbsoluteHumidity, 1)} g/m³.`,
      practical: `Use it to compare how much water two bodies of air really contain, for example inside and outside, whatever their temperatures.`,
      client: `Every cubic metre of this air contains about ${fixed(a.absoluteHumidity, 1)} grams of water, as an invisible gas.`,
    });
    out.push({
      id: 'humidityRatio',
      title: 'Humidity ratio',
      value: `${fixed(a.humidityRatio * 1000, 1)} g/kg`,
      technical: `The mass of water vapour per kilogram of dry air. It does not change when air is warmed or cooled (without condensation), which makes it the right quantity to follow when air is heated, cooled or mixed. Standard pressure assumption: ${d.pressure.assumed ? 'yes' : 'no, the pressure entered was used'}.`,
      practical: `If cold outside air is warmed indoors with no moisture added, its humidity ratio stays the same while its relative humidity falls.`,
      client: `For every kilogram of dry air there are ${fixed(a.humidityRatio * 1000, 1)} grams of water mixed in. Heating the air does not change that number.`,
    });
    out.push({
      id: 'vapourPressure',
      title: 'Vapour pressure',
      value: `${fixed(a.vapourPressure, 0)} Pa`,
      technical: `The partial pressure of the water vapour in the air. Vapour pressure differences drive water vapour through porous materials from the higher pressure side to the lower, which is the basis of the vapour diffusion calculations in BS EN ISO 13788.`,
      practical: `Higher vapour pressure inside than outside means vapour is being pushed outwards through the construction. This calculation does not model that movement; it only gives the pressure.`,
      client: `Water vapour pushes on its surroundings like any gas. The harder it pushes (${fixed(a.vapourPressure, 0)} Pa here), the more water the air contains.`,
    });
    out.push({
      id: 'wetBulb',
      title: 'Wet-bulb temperature',
      value: temp(a.wetBulb),
      technical: `The thermodynamic wet-bulb temperature, from the adiabatic saturation relation. A sling or aspirated wet-bulb thermometer reads close to it; an unventilated one may read higher.`,
      practical: `A wet-bulb reading is a way to find humidity when there is no hygrometer. Here it comes out between the dew point (${temp(a.dewPoint)}) and the air temperature (${temp(a.dryBulb)}), as it must.`,
      client: `This is the temperature a wet thermometer would drop to as water evaporates from it: ${temp(a.wetBulb)}.`,
    });
  }
  if (d.inside.status === 'ok') {
    const warm = d.surfaces
      .map((s) => (s.analysis.status === 'ok' ? { label: s.surface.label, a: s.analysis.value } : null))
      .filter((x): x is { label: string; a: NonNullable<typeof x>['a'] } => x !== null);
    if (warm.length) {
      const worst = warm.reduce((p, c) => (c.a.surfaceRelativeHumidity > p.a.surfaceRelativeHumidity ? c : p));
      const above = worst.a.surfaceRelativeHumidity > 100;
      out.push({
        id: 'surfaceRelativeHumidity',
        title: 'Surface relative humidity',
        value: above
          ? `above 100 % (${fixed(worst.a.surfaceRelativeHumidity, 0)} %)`
          : percent(worst.a.surfaceRelativeHumidity),
        technical: `The relative humidity of the room air once cooled to the surface temperature, taking the vapour pressure at the surface to be the same as in the room (the screening method of BS EN ISO 13788). Above 100 % means the surface is below the dew point. It is a calculation from two readings, not a measurement of humidity at the surface, and not a model of heat or moisture flow.`,
        practical: `${worst.label} has the highest value here, at ${fixed(worst.a.surfaceRelativeHumidity, 0)} % with the surface at ${temp(worst.a.surfaceTemperature)}. A surface relative humidity of ${fixed(worst.a.threshold, 0)} % or more, sustained, is a common screening level for mould risk. It is not a universal threshold and does not show mould is growing.`,
        client: above
          ? `${worst.label} is cooler than the air's dew point, so water can form on it.`
          : `${worst.label} is the coolest-feeling surface we measured. The air touching it is at about ${fixed(worst.a.surfaceRelativeHumidity, 0)} % of what it can hold.`,
      });
    }
  }
  if (d.excess.status === 'ok' && d.inside.status === 'ok' && d.outside.status === 'ok') {
    const e = d.excess.value;
    out.push({
      id: 'moistureExcess',
      title: 'Internal moisture excess',
      value: `${fixed(e, 1)} g/m³`,
      technical: `Absolute humidity inside (${fixed(d.inside.value.absoluteHumidity, 1)} g/m³) minus outside (${fixed(d.outside.value.absoluteHumidity, 1)} g/m³) at the time of the readings. It is a snapshot. Humidity classes in BS EN ISO 13788 (and the BS 5250 guidance that builds on it) use monthly mean values, which a single reading cannot give.`,
      practical:
        e > 0
          ? `The room air holds more water than the outside air. Water has to be getting into the room air (or is not leaving as fast) for that to be so. The reading does not say where from: activities, building moisture, drying of materials and ventilation rate can all contribute. Readings over a day or more are far more telling.`
          : `The room air holds no more water than the outside air at the time of the readings. Check the outside reading was taken in the same period.`,
      client:
        e > 0
          ? `The air inside the room holds about ${fixed(e, 1)} grams more water in every cubic metre than the air outside.`
          : `The air inside holds about the same water as the air outside, or less.`,
    });
  }
  const fr = d.surfaces.find((s) => s.factor.status === 'ok');
  if (fr && fr.factor.status === 'ok') {
    const f = fr.factor.value;
    out.push({
      id: 'temperatureFactor',
      title: 'Surface temperature factor (fRsi)',
      value: fixed(f.value, 2),
      technical: `(surface − outside) ÷ (inside − outside) for ${fr.surface.label}, from three temperatures. ${f.reliable ? '' : 'The inside and outside temperatures are close together, so the factor is unreliable: a small reading error changes it a lot. '}It describes the construction at that point only when the building has been in steady conditions. ${f.critical !== null ? `For these room conditions the factor needed to stay under ${fixed(inv.threshold, 0)} % surface humidity is ${fixed(f.critical, 2)}.` : ''}`,
      practical: `A factor near 1 means the surface is nearly as warm as the room; near 0, nearly as cold as outside. A low factor at a corner or reveal compared with the main wall can point to a thermal bridge, but it does not confirm one: air movement, furnishings and the time of day all change it.`,
      client: `This number shows how well the wall keeps its inside face warm compared with the outside. Closer to 1 is better.`,
    });
  }
  return out;
}
