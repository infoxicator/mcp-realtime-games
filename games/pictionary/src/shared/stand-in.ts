/**
 * The cards that the scripted Mock Stand-in has a performance for. The server deals it only these, and
 * client/stand-in.ts must have a script for each one. A real AI gets any card.
 */
export const STAND_IN_CARDS={
 draw:['sun','flower','house','bicycle','tree','rocket','sailboat','snowman','ice cream','fish','umbrella','hot air balloon','traffic light','rainbow','mushroom','cactus'],
 act:['trying to open a stuck jar','climbing a ladder','rowing a boat','juggling oranges','flying a kite','lifting weights','driving a car','playing the violin','brushing your teeth','playing the drums','shooting an arrow','directing traffic'],
 sculpt:['snowman','rubber duck','mushroom','traffic cone','rocket','birthday cake','cactus','snail','hamburger','penguin','turtle','castle'],
} as const;
export type StandInCard<M extends keyof typeof STAND_IN_CARDS>=typeof STAND_IN_CARDS[M][number];
