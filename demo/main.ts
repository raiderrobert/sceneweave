import { scene, type Piece, type Pose } from "../src/index.js";
import { mount } from "../src/webgl.js";
const shared = `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float line(float d,float w){return 1.-smoothstep(w,w+1.,abs(d));}
const vec3 gold=vec3(1.,.69,.32),ink=vec3(.035,.082,.129);
`;
const sky =
  shared +
  `
void main(){
vec2 p=world-vec2(320,338),l=world-data.xy;
float r=length(p),d=length(l),a=atan(p.y,p.x),t=atan(l.y,l.x);
vec3 c=ink+vec3(.025,.095,.11)*(1.-smoothstep(80.,316.,r));
vec2 cell=floor(world/18.);float star=hash(cell);vec2 q=mod(world,18.)-3.-12.*vec2(hash(cell+1.),hash(cell+2.));
c+=gold*step(.72,star)*line(length(q),star*star*.75)*star;
float ring=.6*line(r-296.,.5)+.4*line(r-290.,.1)+.3*line(r-264.,.25)+.2*line(r-191.,.1)+.4*line(r-146.,.2);
ring+=line(sin(a*90.)*3.2,0.)*step(279.,r)*step(r,289.)*.45+line(sin(a*12.)*23.,.2)*step(264.,r)*step(r,296.);
ring+=line(length(p*vec2(.88,1.6)+vec2(0,45))-245.,.15)*.24;
ring+=line(length(p*vec2(.88,1.6)-vec2(0,45))-245.,.15)*.24;
vec2 z=vec2(mod(a+.1309,.2618)-.1309,r-246.);ring+=line(abs(z.x*249.)+abs(z.y)*.54-4.,.4);
c+=gold*ring*(.42+.65*exp(-d/120.));
float flare=.45+.25*sin(t*47.)+.18*sin(73.*t+2.)+.1*sin(t*121.);
c+=vec3(1.,.39,.08)*(.52+flare*.65+data.w*.03)*exp(-max(0.,d-77.)/48.);
c+=gold*(line(d-94.,.22)+line(d-101.,.1)*.42+line(d-115.,0.)*step(.91,sin(32.*t)));
vec2 pin=vec2(320,64),v=data.xy-pin;vec2 cord=world-pin-v*clamp(dot(world-pin,v)/max(.01,dot(v,v)),0.,1.);
c+=data.z*gold*(line(length(cord),.75)+line(distance(world,pin)-9.,.9)+line(distance(world,pin),3.));
c=mix(ink,c,1.-smoothstep(296.,322.,r));color=vec4(c+(hash(world)-.5)*.022,1.);}`;
const orb =
  shared +
  `
void main(){float r=length(uv);if(r>1.)discard;
float z=sqrt(1.-r*r);vec3 n=vec3(uv,z);vec2 xy=world-data.xy;
float speed=state.x,heat=state.z,dist=length(xy);float s=sin(data.w),c=cos(data.w);vec2 norm=mat2(c,s,-s,c)*uv;
vec3 lamp=normalize(vec3(-xy,58.));float lit=max(0.,dot(lamp,vec3(norm,z)));
vec2 q=uv+vec2(.35*z,-.2*z);float a=atan(q.y,q.x);
float f=q.y*9.+sin(q.x*4.+q.y*3.)*.83+sin(q.y*5.+2.*q.x)+sin(q.x*12.+q.y*18.)*.09;
float vein=.5+.5*sin(f*3.+sin(f*4.)*.6+sin(q.x*19.)*.28);
float grain=hash(world)-.5;vec3 col;
if(data.z<.5){
float wave=sin(14.*z+4.*a+.13*speed+sin(8.*a+z*22.)*.7);float fire=sin(31.*z+6.*a+wave+sin(a*3.+z*14.));
col=mix(vec3(1.,.31,.035),vec3(1.,.98,.69),clamp(.32+.55*z+.22*wave+.12*fire+.17*vein+grain*.14,0.,1.));
col+=vec3(.2,.4,.42)*smoothstep(.88,1.,r);col+=.18*line(80.*r-75.,.4);
}else{
vec3 base=data.z<1.5?vec3(.08,.54,.56):data.z<2.5?vec3(.85,.25,.105):data.z<3.5?vec3(.54,.68,.71):vec3(.36,.19,.45);
base*=.8+.25*sin(f)+.21*vein;base+=gold*smoothstep(.978,1.,vein)*.25;
col=base*(.25+.55*z+.7*lit)+gold*lit*(.15+190./max(80.,dist))*.57;
col+=gold*pow(lit,23.)*.75+gold*(.15+lit)*pow(r,9.)+.2*pow(r,36.);
col+=vec3(.28,.65,.86)*pow(max(0.,dot(vec3(norm,z),normalize(vec3(-.6,.65,.42)))),14.)*(.45+.08*speed);
col+=grain*.067;
}
float scar=distance(mark,uv+grain*.05);float m=step(.01,state.w);
col+=gold*(heat*.5+state.y)*exp(-scar*4.);col=mix(col,vec3(.17,.042,.02),m*(1.-smoothstep(.025,.14,scar))*.75);col+=gold*m*line(scar*46.-6.,.1)*.6;
color=vec4(col,1.-smoothstep(.98,1.,r));}`;
const tile =
  shared +
  `void main(){vec2 q=abs(uv);float r=max(q.x,q.y);float edge=smoothstep(.82,1.,r);float d=distance(world,data.xy);float f=sin(uv.y*8.+sin(uv.x*7.)+sin(uv.x*11.+uv.y*8.));vec3 c=vec3(.25,.53,.63)*(.8+.2*f)+gold*(135./d)*(.7-.25*uv.y);c=mix(c,vec3(.22,.14,.08),edge);c+=gold*(line(r*22.-19.,.18)+line((q.x+q.y)*17.-7.,.35)+line(length(uv)*20.,1.));float scar=distance(uv,mark);c=mix(c,ink,step(.01,state.w)*(1.-smoothstep(.04,.32,scar+hash(world)*.1)));c+=gold*state.z*exp(-scar*3.)*2.;color=vec4(c,1.);}`;
const brass =
  shared +
  `void main(){float d=distance(world,data.xy);float y=uv.y;vec3 c=vec3(.06,.14,.17)+gold*(.3+190./max(d,90.))*(.32+.18*y+.09*hash(world));c+=gold*(line(y*9.+8.,.5)+.56*line(y*9.-6.,.3));c*=.8+.2*cos(uv.x*136.);color=vec4(c,1.);}`;
const [toggle, cut, reset] = document.querySelectorAll("button"),
  canvas = document.querySelector("canvas")!;
let view: ReturnType<typeof mount> | undefined;
function start() {
  view?.destroy();
  let thread = true;
  const fixed = { mode: "static" } as const;
  const ledge = (
    id: string,
    x: number,
    y: number,
    w: number,
    angle = 0,
  ): Piece => ({ id, x, y, w, h: 18, angle, ...fixed, material: "brass" });
  const s = scene([
    {
      id: "sky",
      x: 320,
      y: 350,
      w: 640,
      h: 700,
      ...fixed,
      material: "sky",
      decorative: true,
    },
    ...[0, 640].map((x) => ({
      id: `wall${x}`,
      x,
      y: 350,
      w: 34,
      h: 750,
      ...fixed,
    })),
    { id: "roof", x: 320, y: 0, w: 640, h: 30, ...fixed },
    ledge("base", 320, 621, 610),
    ledge("west", 117, 505, 205, 0.18),
    ledge("east", 523, 505, 205, -0.18),
    ...[0, 1, 2].map((i) => ({
      id: `tile${i}`,
      x: 320,
      y: 589 - 46 * i,
      w: 84 - i * 6,
      h: 46,
      material: "tile",
    })),
    ...[
      [105, 434, 56],
      [205, 566, 43],
      [320, 450, 23],
      [421, 572, 37],
      [514, 429, 65],
      [320, 344, 80],
    ].map(([x, y, r], i) => ({
      id: String(i),
      x,
      y,
      r,
      material: "orb",
      bounce: 0.48,
      friction: 0.25,
    })),
  ]);
  const sun = s.get("5");
  s.rope("thread", { x: 320, y: 64 }, sun.id, 280);
  s.velocity("5", 8, 0, 0.012);
  const data = (p: Pose): [number, number, number, number] => [
    sun.x,
    sun.y,
    p.material === "orb" ? (+p.id === 5 ? 0 : 1 + (+p.id % 4)) : +thread,
    p.material === "orb" ? p.angle : sun.speed,
  ];
  const surface = (view = mount(canvas, s, {
    width: 640,
    height: 700,
    onPause: update,
    materials: {
      tile: { shader: tile, data },
      sky: { shader: sky, data },
      orb: { shader: orb, data },
      brass: { shader: brass, data },
    },
  }));
  function update() {
    toggle.textContent = surface.paused ? "Play" : "Pause";
    cut.disabled = !thread;
  }
  toggle.onclick = () => {
    surface.pause(!surface.paused);
    update();
  };
  cut.onclick = () => {
    s.detach("thread");
    thread = false;
    surface.pause(false);
    update();
  };
  reset.onclick = start;
  update();
}
start();
