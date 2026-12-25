import {CAFE_ITEMS,DESK_ITEMS,HARBOR_BOATS,PARADE_ANIMALS,SHELF_TOYS,type CafeItem,type DeskItem,type DetectiveScene,type HarborBoat} from '../src/shared/stage';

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
swatting a fly|swat a fly|swatting a bug|fly swatter
playing the guitar|playing guitar|play guitar|guitar|strumming a guitar
taking a selfie|taking a photo|take a selfie|selfie|taking a picture
lifting weights|weightlifting|weight lifting|lifting a barbell|lift weights
bowling|throwing a bowling ball|going bowling
swimming|swim|front crawl
driving a car|driving|drive a car|steering a car
playing tennis|tennis|serving a tennis ball
playing the drums|drumming|playing drums|drums
shooting an arrow|archery|shooting a bow|bow and arrow
eating spaghetti|eating noodles|eating pasta|spaghetti|noodles
directing traffic|traffic police|stopping traffic|traffic cop
tiptoeing past a sleeping baby|tiptoeing|sneaking|tiptoe|creeping
playing the violin|playing violin|violin|fiddle
opening an umbrella|umbrella|putting up an umbrella|open an umbrella
taking a shower|showering|shower|washing your hair|having a shower
fishing|catching a fish|casting a fishing rod|fishing rod|go fishing`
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
rocket|spaceship
hamburger|burger|cheeseburger
castle|sandcastle|sand castle
turtle|tortoise
penguin
caterpillar|worm
robot
candle
octopus|squid
hammer|mallet
crab
giraffe
palm tree|tree
dumbbell|weights|barbell
train|steam train|locomotive
bee|bumblebee
igloo`
 .split('\n')
 .map(line=>line.split('|'));

/** The same mixed-up letters every time, never the word itself. Made from the word, so that no letter can be wrong. */
export function scramble(word:string){
 const letters=[...word.toUpperCase()];
 let seed=[...word].reduce((sum,c)=>sum*31+c.charCodeAt(0)>>>0,7);
 do for(let i=letters.length-1;i>0;i--){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const j=(seed>>>16)%(i+1);[letters[i],letters[j]]=[letters[j],letters[i]];
 }while(letters.join('')===word.toUpperCase());
 return letters.join(' ');
}
const SCRAMBLED=`lightning puzzle acrobat compass playground lantern parachute penguin volcano pumpkin dolphin blanket trumpet pirate balloon giraffe
octopus popcorn backpack snowflake treasure pancake elephant kangaroo sandwich scarecrow`.split(/\s+/);
const BLANKS:[string,...string[]][]=[
 ['A baker dusts the counter with _____ before rolling dough.','flour'],
 ['You open an _____ overhead when heavy rain starts to fall.','umbrella'],
 ['A ship drops its heavy iron _____ to stay parked in a harbor.','anchor'],
 ['A squirrel buries an _____ in autumn to save it for winter.','acorn','nut'],
 ['You flip an _____ upside down to watch sand measure the minutes.','hourglass','egg timer'],
 ['A tall coastal _____ flashes its rotating beam to guide ships at night.','lighthouse'],
 ['A cyclist rings a tiny brass _____ on the handlebars to warn walkers.','bell'],
 ['You make a wish and blow out the _____ on your birthday cake.','candles','candle'],
 ['A spider spins a _____ and waits for its dinner.','web','cobweb','spider web'],
 ['The bride turned round and threw her _____ over her shoulder.','bouquet','flowers'],
 ['When the power goes out, you feel around the drawer for a _____.','torch','flashlight','candle'],
 ['A snail never leaves home, because it carries its _____ on its back.','shell','house','home'],
 ['The magician reached into the top hat and pulled out a _____.','rabbit','bunny'],
 ['Penguins in a hurry slide over the ice on their _____.','bellies','belly','stomachs','stomach','tummies','tummy'],
 ['The knights lowered the _____ so that friends could cross the moat.','drawbridge','bridge'],
 ['Push a _____ into the bottle so that the message stays dry.','cork','stopper'],
 ['Hold a _____ to your ear and you can hear the sea.','shell','seashell','sea shell'],
 ['To wake a sleeping computer, wiggle the _____.','mouse'],
];
const TWISTS:[string,...string[]][]=[
 ['Spell "straw" backwards.','warts'],
 ['Spell "drawer" backwards.','reward'],
 ['Spell "stressed" backwards.','desserts'],
 ['Spell "knits" backwards.','stink'],
 ['Join "rain" to something tied with a ribbon to name a colorful sky arc.','rainbow'],
 ['Join "butter" to a small buzzing insect to name one with bright wings.','butterfly'],
 ['Replace the first letter of "shore" to spell a small household task.','chore'],
 ['Remove the second letter from "paint" to get a unit of liquid volume.','pint'],
 ['Take the first letter off "snail" to get something you hit with a hammer.','nail'],
 ['Take the last letter off "plane" to get something an architect draws.','plan'],
 ['Put one letter in front of "lock" to get something that ticks.','clock'],
 ['What color is hidden across two words in "a big old barn"?','gold'],
 ['Which animal is hidden across two words in "grab bitter lemons"?','rabbit'],
 ['Which animal is hidden across two words in "is he epic"?','sheep'],
 ['Which fruit is hidden across two words in "a cheap pleasure"?','apple'],
];
/** Original fill-in-the-blank, unscramble and word twist cards. No general-knowledge trivia. */
export const WORDPLAY:readonly (readonly [string,...string[]])[]=[
 ...SCRAMBLED.map((word):[string,...string[]]=>['Unscramble: '+scramble(word),word]),
 ...BLANKS.map(([text,...answers]):[string,...string[]]=>['Fill in the blank: '+text,...answers as [string]]),
 ...TWISTS,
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
 left:['left','left side','left one','left cup'],
 middle:['middle','middle one','middle cup','center','centre'],
 right:['right','right side','right one','right cup'],
 duck:['duck','duckling','chick'],
 penguin:['penguin'],
 rabbit:['rabbit','bunny','hare'],
 turtle:['turtle','tortoise'],
 robot:['robot'],
 teddy:['teddy','teddy bear','bear'],
 drum:['drum','drums','drum kit'],
 dinosaur:['dinosaur','dino','dragon','t rex','trex'],
 rocket:['rocket','rocket ship','spaceship','space rocket'],
};

/**
 * Generates illustrated Detective mini-mysteries whose questions test identity,
 * direction, and spatial changes (not just colors — color-blind accessible and richly visual).
 */
export function generateDetectiveCard(random:()=>number):{scene:DetectiveScene;clue:string;answers:string[]}{
 const variant=Math.floor(random()*6);
 const place=()=>Math.floor(random()*3) as 0|1|2;

 // Four animals walk past, one of them with a balloon.
 if(variant===3){
  const animals=shuffle(PARADE_ANIMALS,random),balloon=Math.floor(random()*4),spot=Math.floor(random()*4);
  const scene:DetectiveScene={kind:'parade',animals,balloon};
  return random()<.7
   ?{scene,clue:`Which animal came ${['first','second','third','last'][spot]} in the parade?`,answers:ITEM_SYNONYMS[animals[spot]]}
   :{scene,clue:'Which animal had the red balloon?',answers:ITEM_SYNONYMS[animals[balloon]]};
 }
 // One ball, three cups, three swaps.
 if(variant===4){
  const pairs=[[0,1],[1,2],[0,2]] as [0|1|2,0|1|2][],start=place(),swaps:[0|1|2,0|1|2][]=[];
  let ball:number=start;
  for(let i=0;i<3;i++){
   const last=swaps.at(-1),free=pairs.filter(p=>p!==last),pair=free[Math.floor(random()*free.length)];
   swaps.push(pair);ball=ball===pair[0]?pair[1]:ball===pair[1]?pair[0]:ball;
  }
  return {scene:{kind:'cups',start,swaps},clue:'Where is the red ball now: left, middle or right?',answers:ITEM_SYNONYMS[['left','middle','right'][ball]]};
 }
 // The lights go out, and one toy is another one when they come back.
 if(variant===5){
  const order=shuffle(SHELF_TOYS,random),toys=order.slice(0,4),arrival=order[4],changed=Math.floor(random()*4);
  const scene:DetectiveScene={kind:'shelf',toys,changed,arrival};
  return random()<.5
   ?{scene,clue:'Which toy is new on the shelf?',answers:ITEM_SYNONYMS[arrival]}
   :{scene,clue:'Which toy vanished in the dark?',answers:ITEM_SYNONYMS[toys[changed]]};
 }

 // 1. Bakery Counter Heist: croissant, cupcake, pretzel + a thieving cat from left or right
 if(variant===0){
  const items=shuffle(CAFE_ITEMS,random) as [CafeItem,CafeItem,CafeItem];
  const takenIndex=Math.floor(random()*3) as 0|1|2;
  const pawSide:('left'|'right')=random()<0.5?'left':'right';
  const scene:DetectiveScene={kind:'cafe',items,takenIndex,pawSide};
  if(random()<0.65){
   const stolen=items[takenIndex];
   return {scene,clue:'Which pastry disappeared from the bakery counter?',answers:ITEM_SYNONYMS[stolen]};
  }
  return {scene,clue:'Which side did the cat come from: left or right?',answers:ITEM_SYNONYMS[pawSide]};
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
 return {scene,clue:'Which way does the lighthouse flag blow at the end: left or right?',answers:ITEM_SYNONYMS[flagDir]};
}
