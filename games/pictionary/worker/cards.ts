import {CAFE_ITEMS,DESK_ITEMS,HARBOR_BOATS,type CafeItem,type DeskItem,type DetectiveScene,type HarborBoat} from '../src/shared/stage';

/**
 * Original party-game decks (server-only; never exposed wholesale to clients or models).
 * No general-knowledge trivia.
 */
export const ACTIONS=`trying to open a stuck jar|opening a stuck jar|opening a jar|opening the jar|open a jar|open the jar|open jar|unscrewing a jar|unscrewing a lid|opening a lid|stuck jar|jar lid
walking a dog|walk a dog|walk the dog|walking the dog
rowing a boat|rowing|row a boat|rowboat|paddling a boat
peeling a banana|peel a banana|eating a banana|banana
catching a butterfly|catch a butterfly|chasing a butterfly|butterfly net
walking against the wind|walking in strong wind|windy walk|fighting the wind|strong wind
juggling oranges|juggling|juggle|juggling balls
putting up a tent|pitching a tent|setting up a tent|pitch a tent|camping tent
brushing your teeth|brushing teeth|brush teeth|brush your teeth|toothbrushing
milking a cow|milk a cow|milking
slipping on a banana peel|slipping on a banana|slipping|slipping on a banana skin|banana peel|slip on a banana
climbing a ladder|going up a ladder|climb a ladder|climbing up a ladder|ladder
hammering a nail|hammering|hammer a nail|using a hammer
untangling headphones|untangling earbuds|untangling wires|tangled headphones
blowing up a balloon|inflating a balloon|blowing a balloon|blow up a balloon|balloon
riding a rodeo bull|bull riding|riding a bull|rodeo
flying a kite|fly a kite|kite flying
wrapping a present|wrapping a gift|wrap a present|wrap a gift
building a snowman|make a snowman|making a snowman|build a snowman
feeding a baby|feeding an infant|feed a baby|spoon feeding
riding a unicycle|unicycling|ride a unicycle|unicycle
washing a window|cleaning windows|washing windows|cleaning a window|wiping a window
throwing a boomerang|throw a boomerang|boomerang
swatting a fly|swat a fly|swatting a bug|fly swatter`
 .split('\n')
 .map(line=>line.split('|'));

export const SCULPT=`rubber duck|duck|bath duck
mushroom|toadstool
snowman
cactus
traffic cone|cone
birthday cake|cake
sailboat|boat
coffee mug|mug|coffee cup
elephant
seahorse
toothbrush
ice cream cone|ice cream
snail
headphones
lighthouse
balanced rock|stack of rocks|rock tower
teapot
rocket|spaceship`
 .split('\n')
 .map(line=>line.split('|'));

/** Original fill-in-the-blank and unscramble cards. No general-knowledge trivia. */
export const WORDPLAY:readonly (readonly [string,...string[]])[]=[
 ['Unscramble: H G L I T N G I N','lightning'],
 ['Unscramble: Z L E Z P U','puzzle'],
 ['Unscramble: R B A C T O A','acrobat'],
 ['Unscramble: M C O S P A S','compass'],
 ['Unscramble: P N O G U R D Y A L','playground'],
 ['Unscramble: N R E L A T N','lantern'],
 ['Unscramble: C H A R P U T E A','parachute'],
 ['Fill in the blank: A baker dusts the counter with _____ before rolling dough.','flour'],
 ['Fill in the blank: You open an _____ overhead when heavy rain starts to fall.','umbrella'],
 ['Fill in the blank: A ship drops its heavy iron _____ to stay parked in a harbor.','anchor'],
 ['Fill in the blank: A squirrel buries an _____ in autumn to save it for winter.','acorn'],
 ['Fill in the blank: You flip an _____ upside down to watch sand measure the minutes.','hourglass'],
 ['Fill in the blank: A tall coastal _____ flashes its rotating beam to guide ships at night.','lighthouse'],
 ['Fill in the blank: A cyclist rings a tiny brass _____ on the handlebars to warn walkers.','bell'],
 ['Spell "straw" backwards.','warts'],
 ['Spell "drawer" backwards.','reward'],
 ['Spell "stressed" backwards.','desserts'],
 ['Join "rain" to something tied with a ribbon to name a colorful sky arc.','rainbow'],
 ['Replace the first letter of "shore" to spell a small household task.','chore'],
 ['Remove the second letter from "paint" to get a unit of liquid volume.','pint'],
 ['What color is hidden across two adjacent words in "a big old barn"?','gold'],
];

function shuffle<T>(list:readonly T[],random:()=>number):T[]{
 const out=[...list];
 for(let i=out.length-1;i>0;i--){
  const j=Math.floor(random()*(i+1));
  [out[i],out[j]]=[out[j],out[i]];
 }
 return out;
}

const ITEM_SYNONYMS:Record<string,string[]>={
 croissant:['croissant','pastry'],
 cupcake:['cupcake','muffin','cake'],
 pretzel:['pretzel'],
 globe:['globe','world','earth'],
 lamp:['lamp','desk lamp'],
 mug:['mug','cup','coffee mug','coffee cup'],
 book:['book','notebook'],
 sailboat:['sailboat','sail boat','yacht'],
 tugboat:['tugboat','tug boat','steamboat','ship'],
 kayak:['kayak','canoe','rowboat'],
 left:['left','left side'],
 right:['right','right side'],
};

/**
 * Generates illustrated Detective mini-mysteries whose questions test identity,
 * direction, and spatial changes (not just colors — color-blind accessible and richly visual).
 */
export function generateDetectiveCard(random:()=>number):{scene:DetectiveScene;clue:string;answers:string[]}{
 const variant=Math.floor(random()*3);

 // 1. Bakery Counter Heist: croissant, cupcake, pretzel + mischievous cat paw from left or right
 if(variant===0){
  const items=shuffle(CAFE_ITEMS,random) as [CafeItem,CafeItem,CafeItem];
  const takenIndex=Math.floor(random()*3) as 0|1|2;
  const pawSide:('left'|'right')=random()<0.5?'left':'right';
  const scene:DetectiveScene={kind:'cafe',items,takenIndex,pawSide};
  if(random()<0.65){
   const stolen=items[takenIndex];
   return {scene,clue:'Which pastry disappeared from the bakery counter?',answers:ITEM_SYNONYMS[stolen]};
  }
  return {scene,clue:'Which side did the cat paw reach in from — left or right?',answers:ITEM_SYNONYMS[pawSide]};
 }

 // 2. Study Desk Shuffle: globe, lamp, mug, book; two swap and a paper airplane lands on one
 if(variant===1){
  const items=shuffle(DESK_ITEMS,random) as [DeskItem,DeskItem,DeskItem,DeskItem];
  const pairs:readonly [0|1|2|3,0|1|2|3][]=[[0,1],[1,2],[2,3],[0,2],[1,3],[0,3]];
  const swapPair=pairs[Math.floor(random()*pairs.length)];
  const planeTarget=Math.floor(random()*4) as 0|1|2|3;
  const scene:DetectiveScene={kind:'desk',items,swapPair,planeTarget};
  if(random()<0.55){
   const finalItems=[...items];
   [finalItems[swapPair[0]],finalItems[swapPair[1]]]=[finalItems[swapPair[1]],finalItems[swapPair[0]]];
   const landedOn=finalItems[planeTarget];
   return {scene,clue:'Which desk object did the paper airplane land on?',answers:ITEM_SYNONYMS[landedOn]};
  }
  const leftObj=swapPair[0]===0?items[swapPair[1]]:swapPair[1]===0?items[swapPair[0]]:items[0];
  return {scene,clue:'Which object ended up on the far left of the desk?',answers:ITEM_SYNONYMS[leftObj]};
 }

 // 3. Harbor Pier Mystery: sailboat, tugboat, kayak moored along the pier; one sails out to sea
 const boats=shuffle(HARBOR_BOATS,random) as [HarborBoat,HarborBoat,HarborBoat];
 const departedIndex=Math.floor(random()*3) as 0|1|2;
 const flagDir:('left'|'right')=random()<0.5?'left':'right';
 const scene:DetectiveScene={kind:'harbor',boats,departedIndex,flagDir};
 if(random()<0.65){
  const gone=boats[departedIndex];
  return {scene,clue:'Which boat sailed away from the harbor pier?',answers:ITEM_SYNONYMS[gone]};
 }
 return {scene,clue:'Which way is the lighthouse flag blowing in AFTER — left or right?',answers:ITEM_SYNONYMS[flagDir]};
}
