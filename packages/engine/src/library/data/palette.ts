/**
 * The catalogue's colours.
 *
 * Before this file every icon module declared its own near-duplicates — four
 * different golds, three greens called `LEAF` — and the library looked like
 * thirteen people had drawn it, because thirteen sets of colours is exactly
 * what a viewer reads as thirteen different hands.
 *
 * The palette is built the way an embroiderer works: in **families of three**.
 * A shape gets its base colour, a darker tone for the side facing away from
 * the light, and a lighter one for the side facing it. Three tones is what
 * makes a flat silhouette look like an object, and it is also about as many
 * thread changes as anyone will tolerate for one icon.
 *
 * Every value is chosen to exist as a real 40-weight polyester thread rather
 * than sampled from a screen. Saturated near-neon colours look fine on a
 * monitor and have no spool.
 */

/*
 * Keylines.
 *
 * The outline around an icon, its eyes, and its interior detail lines are all
 * one part in one of these — see `keyline.ts`. There are three rather than one
 * because a warm brown line around a silver anchor looks like mud, and only
 * three because every additional keyline tone is another stop of the machine on
 * an icon that has already spent its colour budget on the artwork.
 *
 * `INK` stays exactly what it was. It is true near-black, which is right for a
 * pupil or a cast-iron pot and wrong for a line drawn around a pumpkin.
 */
export const OUTLINE = '#3f302a';
export const OUTLINE_COOL = '#293b43';
export const OUTLINE_RED = '#743735';

/* Metals. */
export const GOLD = '#d2a447';
export const GOLD_DARK = '#9f752b';
export const GOLD_LIGHT = '#efd083';
export const SILVER = '#b7c0c0';
export const SILVER_DARK = '#858f91';
export const SILVER_LIGHT = '#e2e8e5';
export const BRONZE = '#aa7440';
export const COPPER = '#bd7048';

/* Neutrals and line work. */
export const INK = '#262b2a';
export const INK_SOFT = '#414846';
/** Soft facial/interior detail, distinct from both filled charcoal and cast shadow. */
export const DETAIL_SOFT = '#515a57';
export const WHITE = '#faf6ef';
export const CREAM = '#f1e5cf';
export const CREAM_DARK = '#d7c5a9';
export const SHADOW = '#626766';
/** A dark grey that is still a *fill*: penguins, tyres, wrought iron. `INK` fills flat. */
export const CHARCOAL = '#454c4a';

/* Reds and pinks. */
export const RED = '#c95149';
export const RED_DARK = '#963a37';
export const RED_LIGHT = '#e78072';
export const CRIMSON = '#a93d5b';
export const PINK = '#df91a4';
export const PINK_DARK = '#bc687f';
export const PINK_LIGHT = '#f1bdc8';
export const BLUSH = '#e4a3b1';
/** Cheeks at an inch. `BLUSH` is meant for a larger area and reads as a bruise small. */
export const BLUSH_LIGHT = '#f6c9d2';

/* Oranges and yellows. */
export const ORANGE = '#d98643';
export const ORANGE_DARK = '#a95f2d';
export const ORANGE_LIGHT = '#efad70';
export const YELLOW = '#e6b94e';
export const YELLOW_DARK = '#b58d32';
export const YELLOW_LIGHT = '#f3d889';
export const PUMPKIN = '#d87936';
/** Fox, terracotta, autumn leaves — the gap between `COPPER` and `RED`. */
export const RUST = '#ad5b3e';

/* Greens. */
export const GREEN = '#668e63';
export const GREEN_DARK = '#466747';
export const GREEN_LIGHT = '#91b17d';
export const PINE = '#3f7357';
export const PINE_DARK = '#2b513e';
export const PINE_LIGHT = '#6a9671';
export const OLIVE = '#858b55';
export const MINT = '#acd0b1';
/** Leaf undersides and shadow greens, darker than `GREEN_DARK` will go. */
export const GREEN_DEEP = '#365c43';

/* Blues and purples. */
export const BLUE = '#527da1';
export const BLUE_DARK = '#395872';
export const BLUE_LIGHT = '#83a7c3';
export const SKY = '#91c2d5';
export const SKY_LIGHT = '#c7e0e9';
export const NAVY = '#304a60';
export const TEAL = '#428c83';
export const PURPLE = '#806b96';
export const PURPLE_DARK = '#5c4b70';
export const LAVENDER = '#b9acd0';

/* Woods, earth and skin. */
export const WOOD = '#aa7d4e';
export const WOOD_DARK = '#785438';
export const WOOD_LIGHT = '#c8a071';
export const BROWN = '#806049';
export const BROWN_DARK = '#554036';
export const BROWN_LIGHT = '#a68470';
export const EARTH = '#8c7057';
export const FUR = '#ad8057';
export const FUR_DARK = '#76553b';
export const FUR_LIGHT = '#d0aa83';
export const SAND = '#dfc99e';
export const SKIN = '#e5bc99';
export const SKIN_DARK = '#c58f6e';

/* Glass, water and ice. */
export const GLASS = '#d0e2e7';
export const WATER = '#5794b3';
export const WATER_DARK = '#3e6c87';
export const ICE = '#add9e4';
export const ICE_LIGHT = '#e0f0f2';
