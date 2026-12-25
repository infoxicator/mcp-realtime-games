/** Only the server has this list. `|` separates other answers that count. */
export const WORDS=`bicycle|bike|cycle
umbrella|parasol
rocket|rocket ship|spaceship|space rocket
snowman
lighthouse
sailboat|boat|sailing boat|yacht
house|home
tree
sun|sunshine
moon|crescent moon
star
rainbow
cloud
flower|daisy
sunflower
cactus
mushroom|toadstool
apple
banana
cherry|cherries
strawberry
pineapple
watermelon
carrot
pizza|pizza slice|slice of pizza
hamburger|burger|cheeseburger
hot dog
ice cream|ice cream cone|cone
donut|doughnut
cupcake|muffin
birthday cake|cake
lollipop
fried egg|egg
coffee|cup of coffee|coffee cup|mug|coffee mug|cup of tea
teapot|kettle
wine glass|glass of wine|wine|goblet
bottle
fish
shark
whale
octopus
crab
turtle|tortoise
snail
snake
butterfly
bee|bumblebee
spider
ladybug|ladybird
caterpillar
cat|kitten|kitty
dog|puppy
rabbit|bunny
mouse
pig
elephant
giraffe
lion
penguin
owl
duck|duckling
chicken|hen
frog
bat
dinosaur
dragon
unicorn
ghost
robot
alien
snowflake
campfire|fire|bonfire
candle
light bulb|bulb|lightbulb
lamp
television|tv|tv set
computer|desktop computer|monitor
laptop
phone|mobile phone|cell phone|smartphone
camera
clock|wall clock
watch|wristwatch
glasses|spectacles|eyeglasses
sunglasses
hat|top hat
crown
t-shirt|shirt|tee shirt|tshirt
sock
shoe|sneaker|trainer
key
padlock|lock
sword
hammer
saw
scissors
paintbrush|brush
pencil
book|open book
envelope|letter|mail
gift|present|gift box
balloon
hot air balloon
kite
airplane|plane|aeroplane|jet
helicopter
car|automobile
bus|school bus
truck|lorry
train|locomotive|steam train
tractor
traffic light|stoplight|traffic lights
anchor
bridge
castle
windmill
tent
igloo
pyramid|pyramids
volcano
mountain|mountains
island|desert island
palm tree
christmas tree
pumpkin|jack o lantern
skull
heart
eye|eyeball
hand
tooth
foot
smiley|smiley face|happy face|smile
guitar
piano|keyboard
drum|drums
trumpet
microphone|mic
headphones|headset
football|soccer ball|soccer
basketball
tennis racket|tennis racquet|racket
trophy|cup
dice|die
chair
table
bed
door
window
ladder
bathtub|bath|tub
toilet
toothbrush
broom
mailbox|letterbox|postbox
fishing rod|fishing|fishing pole
skateboard
roller skate|roller skates
parachute
telescope
magnet
bomb
diamond|gem
ring|diamond ring
treasure chest|treasure
map|treasure map
flag
rubber duck
hourglass|sand timer|egg timer
magnifying glass
battery
satellite
ufo|flying saucer
planet|saturn
fence
bow tie|bowtie
mermaid
pirate
baseball bat
boomerang`.split('\n').map(line=>line.split('|'));

const plain=(text:string)=>text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const FILLER=new Set(['a','an','the','is','it','its','that','thats','this','maybe','um','some']);
const singular=(word:string)=>word.length>3&&word.endsWith('s')&&!word.endsWith('ss')?word.slice(0,-1):word;
const tokens=(text:string)=>plain(text).split(' ').filter(word=>word&&!FILLER.has(word)).map(singular);

function distance(a:string,b:string){
 let row=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const next=[i];
  for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));
  row=next;
 }
 return row[b.length];
}

/** Compares a guess with every accepted answer. More than one guess at a time is refused. */
export function judge(guess:string,answers:string[]):'correct'|'close'|'wrong'|'long'{
 const said=tokens(guess);
 if(!said.length)return 'wrong';
 const joined=said.join('');
 let close=false;
 for(const answer of answers){
  const wanted=tokens(answer),target=wanted.join('');
  // "a red bicycle" names the word, and must not show up in the feed as a wrong guess.
  const names=said.some((_,start)=>wanted.every((word,i)=>said[start+i]===word));
  if(joined===target||names)return said.length>wanted.length+3?'long':'correct';
  if(target.length>=4&&distance(joined,target)<=(target.length>=7?2:1))close=true;
  if(wanted.length>1&&wanted.some(word=>word.length>3&&said.includes(word)))close=true;
 }
 return said.length>5?'long':close?'close':'wrong';
}

/** Exact normalized comparison for sealed Detective and Wordplay answers (no partial-credit / "close" hints). */
export function judgeExact(guess:string,answers:string[]):'correct'|'wrong'{
 const said=plain(guess);
 if(!said)return 'wrong';
 if(answers.some(answer=>plain(answer)===said))return 'correct';
 // Allow simple filler like "the coral" or "it is gold" if the remainder matches exactly
 const stripped=tokens(guess).join(' ');
 return stripped&&answers.some(answer=>tokens(answer).join(' ')===stripped)?'correct':'wrong';
}
