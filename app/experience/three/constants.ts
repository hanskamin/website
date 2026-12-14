// World units are metres. The player serves from positive Z.

export const HALF_LEN = 11.885;
export const HALF_W = 5.485;
export const SINGLES_W = 4.115;
export const SERVICE_Z = 6.4;
export const NET_H = 0.914;
export const NET_POST_H = 1.07;
export const NET_POST_X = 6.4;

// Grass arena inside the backstop wall (rounded rectangle).
export const ARENA_X = 9.5;
export const ARENA_Z = 17;
// The match bowl extends the runoffs beyond the cutaway.
export const MATCH_X = 10.8;
export const MATCH_Z = 19.55;

export const BALL_R = 0.035;
export const GRAVITY = 9.81;
export const PLAYER_SCALE = 1.015;

export const COLORS = {
  purple: 0x4b2a6b,
  gold: 0xd8b25a,
  line: 0xf6f4ea,
};

export type ViewId = "home" | "music" | "software" | "volunteering" | "play";
