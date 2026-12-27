import { scene, type Piece, type Pose } from "../src/index.js";
import { mount, sphereShadow, impactFlare } from "../src/webgl.js";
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
vec3 c=ink+vec3(.012,.085,.137)*(1.-smoothstep(85.,306.,r));
float band=length(p*vec2(.91,1.)+vec2(82.,36.));
c+=vec3(.016,.065,.069)*exp(-abs(band-166.)/44.);
vec2 cell=floor(world/18.);float star=hash(cell);vec2 q=mod(world,18.)-3.-12.*vec2(hash(cell+1.),hash(cell+2.));
vec3 starlight=mix(vec3(.44,.83,1.),gold,hash(cell+3.));
c+=starlight*step(.7,star)*line(length(q),star*star*.72)*star;
if(star>.976){
  float crosshair=min(abs(q.x),abs(q.y));
  float sparkle=1.-smoothstep(1.,3.,length(q));
  c+=starlight*(exp(-length(q)*.51)+.72*line(crosshair,.02))*sparkle;
}
float ring=.6*line(r-296.,.5)+.4*line(r-290.,.1)+.3*line(r-264.,.25)+.2*line(r-191.,.1)+.4*line(r-146.,.2);
ring+=line(sin(a*90.)*3.2,0.)*step(279.,r)*step(r,289.)*.45+line(sin(a*12.)*23.,.2)*step(264.,r)*step(r,296.);
ring+=line(length(p*vec2(.88,1.6)+vec2(0,45))-245.,.15)*.24;
ring+=line(length(p*vec2(.88,1.6)-vec2(0,45))-245.,.15)*.24;
vec2 z=vec2(mod(a+.1309,.2618)-.1309,r-246.);ring+=line(abs(z.x*249.)+abs(z.y)*.54-4.,.4);
float compass=line(sin(a*6.)*44.,.1)*line(r-280.,14.);
ring+=.6*compass+.42*line(r-299.,.15)*smoothstep(.93,1.,cos(12.*a));
c+=gold*ring*(.5+.6*exp(-d/120.));
float flare=.45+.25*sin(t*47.)+.18*sin(73.*t+2.)+.1*sin(t*121.);
float corona=exp(-max(0.,d-77.)/(42.+.6*data.w));
c+=vec3(1.,.31,.052)*(.49+flare*.78+data.w*.028)*corona;
c+=vec3(1.,.69,.24)*exp(-abs(d-80.)/8.);
c+=gold*(line(d-94.,.22)+line(d-101.,.1)*.42+line(d-115.,0.)*step(.91,sin(32.*t)));
vec2 pin=vec2(320,64),v=data.xy-pin;vec2 cord=world-pin-v*clamp(dot(world-pin,v)/max(.01,dot(v,v)),0.,1.);
c+=data.z*gold*(line(length(cord),.75)+line(distance(world,pin)-9.,.9)+line(distance(world,pin),3.));
c=mix(ink,c+(hash(world)-.5)*.018,1.-smoothstep(300.,320.,r));color=vec4(c,1.);}`;
const orb =
  shared +
  sphereShadow +
  impactFlare +
  `
void main(){
  float r=length(uv),aa=fwidth(r);
  if(r>1.45)discard;
  float z=sqrt(max(0.,1.-r*r)),grain=hash(world)-.5;
  vec2 q=uv+vec2(.27,-.12)*z;
  float s=sin(data.w),c=cos(data.w);
  vec3 normal=vec3(mat2(c,s,-s,c)*uv,z);
  float shadow=data.z<.5?0.:.8*swSphereShadow(normal.xy,data.xy-world);
  float cover=1.-smoothstep(1.-aa,1.+aa,r);
  float flare=swImpactFlare((uv-mark)*1.65,state.y)*(1.-smoothstep(1.36,1.44,r));
  vec3 spark=vec3(1.,.96,.7);
  float flash=clamp(flare,0.,1.);
  float alpha=cover+max(shadow,flash)*(1.-cover);
  if(cover==0.){
    color=vec4(spark*flash/max(.001,alpha),alpha);
    return;
  }
  vec3 col;
  if(data.z<.5){
    float a=atan(uv.y,uv.x);
    float eddy=sin(q.y*9.+sin(q.x*7.))+sin(q.x*8.+q.y*5.+z*6.);
    float plume=sin(z*18.+a*3.+eddy*1.6+state.x*.07);
    float filament=sin(z*36.-a*6.+eddy*3.+plume*1.5);
    float fire=.12+.61*z+.18*plume+.11*filament+.08*grain;
    col=mix(vec3(.94,.14,.012),vec3(1.,.71,.16),smoothstep(.0,.6,fire));
    col=mix(col,vec3(1.,.99,.78),smoothstep(.5,1.,fire));
    col+=vec3(.4,.56,.28)*smoothstep(.88,1.,r)+.35*line(80.*r-75.,.4);
  }else{
    vec2 toSun=data.xy-world;
    vec3 lamp=normalize(vec3(toSun,32.));
    float facing=dot(lamp,normal),day=smoothstep(-.28,.35,facing);
    float f=q.y*11.+sin(q.x*5.+q.y*4.)*.93+sin(q.y*6.+2.*q.x)+sin(q.x*12.+q.y*18.)*.14;
    float vein=sin(f*3.+sin(f*4.)*.62+sin(q.x*19.)*.32);
    vec3 base=data.z<1.5?vec3(.035,.61,.57):data.z<2.5?vec3(.96,.27,.07):data.z<3.5?vec3(.46,.67,.85):vec3(.55,.23,.58);
    base*=.84+.25*sin(f)+.21*vein;
    base+=gold*smoothstep(.972,1.,vein)*.39;
    col=base*(.13+.24*z+.49*day+.36*max(0.,facing));
    col+=gold*(.1+.37*pow(max(0.,facing),3.))*day;
    vec3 reflection=reflect(vec3(0,0,-1),normal);
    float glint=max(0.,dot(lamp,reflection));
    col+=vec3(1.,.93,.71)*(.38*pow(glint,7.)+.84*pow(glint,90.));
    col+=vec3(.2,.56,.88)*pow(max(0.,dot(normal,normalize(vec3(-.58,.7,.34)))),18.)*.58;
    col+=mix(vec3(.16,.37,.54),gold,day)*(.38*pow(r,8.)+.7*pow(r,32.));
    col+=grain*.046;
  }
  float scar=distance(mark,uv+grain*.05);
  col+=gold*state.z*.5*exp(-scar*4.);
  col=mix(col,vec3(.17,.042,.02),step(.01,state.w)*(1.-smoothstep(.025,.14,scar))*.75);
  color=vec4((col*cover+spark*flare)/alpha,alpha);
}`;
const tile =
  shared +
  impactFlare +
  `
void main(){
  vec2 q=abs(uv);
  float r=max(q.x,q.y),grain=hash(world)-.5;
  float d=distance(world,data.xy);
  float f=sin(uv.y*9.+sin(uv.x*6.)+sin(uv.x*9.+uv.y*6.));
  vec3 stone=vec3(.035,.22,.27)*(.86+.27*f)+grain*.055;
  float light=150./max(d,100.);
  vec3 metal=mix(vec3(.43,.22,.08),gold,.52-.41*uv.y+.08*f)*(.78+.52*light);
  vec3 col=mix(stone*(.57+light),metal,smoothstep(.8,.86,r));
  col*=1.-.63*smoothstep(.9,1.,r);
  float inlay=line((q.x+q.y)*17.-9.,.12)+line(length(uv*vec2(1.6,1.))*18.-4.,.2);
  inlay+=line(q.y*21.-14.,.06)*smoothstep(.1,.45,q.x)+line(q.x*32.-20.,.3)*line(q.y*16.,.6);
  col+=gold*inlay*(.65+light*.49);
  float scar=distance(uv,mark);
  col*=1.-.7*step(.01,state.w)*(1.-smoothstep(.04,.32,scar+grain*.1));
  col+=gold*(state.z*exp(-scar*3.)*2.+swImpactFlare((uv-mark)*vec2(data.z,1.),state.y));
  float aa=.6*fwidth(r);
  color=vec4(col,1.-smoothstep(1.-aa,1.+aa,r));
}`;
const brass =
  shared +
  `
void main(){
  float d=distance(world,data.xy),y=uv.y;
  float shine=.32+.68*pow(max(0.,1.-abs(y+.48)),4.);
  vec3 col=vec3(.08,.07,.06)+gold*shine*(.52+125./max(d,90.));
  col+=gold*(line(y*9.+8.,.25)+.55*line(y*9.-6.,.25));
  col*=.93+.07*cos(uv.x*136.)+.1*(hash(world)-.5);
  float pin=length(vec2((abs(uv.x)-1.)*data.z+1.45,y)*9.);
  col+=gold*(line(pin-3.,.15)+.7*line(pin,1.));
  vec2 aa=.6*fwidth(uv);
  vec2 edge=1.-smoothstep(1.-aa,1.+aa,abs(uv));
  color=vec4(col,edge.x*edge.y);
}`;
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
    p.material === "orb"
      ? +p.id === 5
        ? 0
        : 1 + (+p.id % 4)
      : p.material === "brass" || p.material === "tile"
        ? p.w / p.h
        : +thread,
    p.material === "orb" ? p.angle : sun.speed,
  ];
  const surface = (view = mount(canvas, s, {
    width: 640,
    height: 700,
    onPause: update,
    materials: {
      tile: { shader: tile, data, padding: 2 },
      sky: { shader: sky, data },
      orb: { shader: orb, data, padding: 36 },
      brass: { shader: brass, data, padding: 2 },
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
