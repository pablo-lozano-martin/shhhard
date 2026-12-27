import { palette as inksAt } from '../palette.js';
// ---------------------------------------------------------------- the engine
// Shhh.create(canvas) -> { expect(photo), setPhoto(photo, mask, figures), draw({ sx, sy, fx, fy, px, py, w, h, grow, wild, cast, turn, lighter }), ready, gl }. See API.md
// sx,sy STYLE, fx,fy FORM: discs, -1..1, y DOWN (north = -1). px,py COLOUR: 0..1, y down. w: pixels wide; the height follows the photo.
// STYLE is a rim of stations (Shhh.stations, see below). One construction, its numbers travel between them.
// FORM acts on what everything shares. What there is to know about a photo is worked out in reader.js.
(function (root) {
  const COLS = 180, CU = 1 / COLS, CV = CU / .55, TC = 15, TR = 8; // upright cells, .55% wide; a tile is 15 x 8 cells
  const READER = new URL('./reader.js', import.meta.url).href;
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ss = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
  const hex = h => [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255), lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  const lab = c => { const [r, g, b] = c.map(lin), l = Math.cbrt(.4122 * r + .5363 * g + .0514 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
    return [.2105 * l + .7936 * m - .0041 * s, 1.978 * l - 2.4286 * m + .4506 * s, .0259 * l + .7828 * m - .8087 * s]; };
  const mix3 = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  const unlab = ([L, a, b]) => { const l = (L + .3963 * a + .2158 * b) ** 3, m = (L - .1056 * a - .0639 * b) ** 3, s = (L - .0895 * a - 1.2915 * b) ** 3; return [4.0767 * l - 3.3077 * m + .231 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s].map(v => { v = clamp(v); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; }); };
  // the ink that stands clearest of everything under it. inks: [colour, how much it is liked: counts only for a real colour, not for a grey]. under: [colour, how much of it there is 0..1]. Always a pure ink, but for the instant in which one takes over from another
  function pick(inks, under, cap = .30) { const U = under.map(([c, w]) => [lab(c), w]), sc = inks.map(([c, like]) => { const a = lab(c); let d = .9; for (const [u, w] of U) d = Math.min(d, Math.hypot((a[0] - u[0]) * 1.15, a[1] - u[1], a[2] - u[2]) + .9 * (1 - Math.min(1, w * 1.4))); return Math.min(cap, d) + .12 * d + like * Math.min(1, Math.hypot(a[1], a[2]) / .09); }), top = Math.max(...sc), e = sc.map(v => Math.exp((v - top) * 420)), S = e.reduce((a, b) => a + b); const o = [0, 0, 0]; inks.forEach(([c], i) => lab(c).forEach((v, k) => o[k] += v * e[i] / S)); return unlab(o); }
  const SHADER = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
FLAGS
// ================= SHARED: every family draws with this, so every family takes the FORM =================
uniform sampler2D uNo,tP,uTn,uTl,tA,tF;   // noise | photo | ground tone, mask, subject tone, luma | tiles | letters | contour
uniform vec2 R,CEN,Cu,gT,uH; uniform vec4 GR; uniform float HAS,asp,oy,seed; uniform ivec2 tO,tN,tS_;
uniform vec3 INK,DEEP,LOUD,SECOND,PAPER,FIGURE,FLAT,LITE,TWIN;
uniform vec3 gr[5],hr[5],sr[5],xr[5];        // tone ramps, OKLab: ground, subject, shade, a foreign one
uniform vec4 gA,gB,gh[2];                    // lo hi sat warm | duo top exponent grow | twins dx dy scale alpha
uniform float aMark,dMax,uSat,uGrain,uBig,uEdge; uniform float uSlow; uniform vec4 uHeat[4]; uniform vec3 uPrint; uniform vec2 uCool; uniform vec2 mixF; // mixF: drawn by lines or not, amount
uniform vec2 mixB; uniform float uHr;
out vec4 O_;
vec2 scr,scr2; float A;                                 // amount, place inside the family -1..1, size of the cell here in px
float h1(vec3 p){p=fract(p*vec3(.1031,.1030,.0973)+seed);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return textureLod(uNo,(i+f+.5)/256.+seed,0.).r;}
float bayer(vec2 c){ivec2 i=ivec2(mod(c,4.));int x=i.x^i.y;return(float((x&1)*8+(i.y&1)*4+(x&2)+(i.y>>1))+.5)/16.;}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
vec3 toLab(vec3 c){c=mix(c/12.92,pow((c+.055)/1.055,vec3(2.4)),step(.04045,c));
 vec3 l=pow(max(mat3(.4122,.2119,.0883,.5363,.6807,.2817,.0514,.1074,.6300)*c,0.),vec3(1./3.));
 return mat3(.2105,1.978,.0259,.7936,-2.4286,.7828,-.0041,.4506,-.8087)*l;}
vec3 toRgb(vec3 a){vec3 l=mat3(1.,1.,1.,.3963,-.1056,-.0895,.2158,-.0639,-1.2915)*a;l=l*l*l;
 vec3 c=clamp(mat3(4.0767,-1.2684,-.0042,-3.3077,2.6098,-.7034,.2310,-.3413,1.7076)*l,0.,1.);
 return mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c));}
vec3 rmp(vec3 r[5],float t){t=clamp(t,0.,1.)*4.;int i=min(3,int(t));return mix(r[i],r[i+1],t-float(i));}
vec3 grade(vec3 c,float tf,bool her){vec3 lab=toLab(c);float t=pow(clamp((lab.x-gT.x)/(gT.y-gT.x),0.,1.),gB.z);
 vec3 a=vec3(mix(gA.x,gA.y,t),lab.yz*gA.z);a.z+=gA.w*(.5+t);
 return toRgb(mix(a,her?rmp(hr,mix(t,tf,.55)):rmp(gr,(1.-(1.-t)*(1.-.62*gB.x))*gB.y),gB.x));}
vec4 tn4(vec2 s,float lod){vec4 a=textureLod(uTn,s/vec2(1,asp),lod);return vec4(a.r/max(1.-a.g,.03),a.g,a.b/max(a.g,.03),a.a);} // ground tone, mask, subject tone, luma
// ================= THE PICTURE: one construction, and every number in it travels =================
// subject: ink with words on it, thermal colours, photocopy | twins | ground: flat ink, shade, lines | echo | tiles
#define vFlat V1.z
#define vGty V1.w
#define vBody V2.x
#define vWarm V2.y
#define vTil V2.z
#define vEcho V2.w
#define vGr V3.y
#define vGlow V4.x
#define vChar V4.y
#define vOver V4.z
#define vTear V4.w
#define vPrint V5.x
#define vBlk V5.y
uniform vec4 V1,V2,V3,V4,V5;float fU,fX;
// ================= FORM: flames (up) and drips (down) =================
// Both do the same thing: the matter between a foot inside the contour and the contour itself is drawn out, straight up or straight down.
// A pixel on a thread takes its picture from rd(p), so every style lends its own material. Nothing else moves.
uniform vec2 fo; uniform float uLtr,uTg;                          // amount 0..1 of flames, of drips | share of letters among what the flames lose | width of a tongue: narrower on small figures
// a thread, tA_: its line, how much of its width it keeps, its foot, how much it takes | tB_: how long it is now, -1 up 1 down. 0 long: no thread
vec4 tA_;vec2 tB_=vec2(0);                                   // what flames() and drips() found
vec4 sA_;vec2 sB_=vec2(0);                                   // the subject's thread here
vec4 wA_;vec2 wB_=vec2(0);                                   // that of the twin being drawn
vec2 srx(vec2 p){return clamp(p,vec2(0),vec2(1,asp));}
float rowOf(float y){return (y-oy)/Cu.y-float(tO.y);}
vec2 along(vec4 a,vec2 b,vec2 p){if(!FORM||b.x<=0.)return p;float u=clamp((p.y-a.z)*b.y/b.x,0.,1.);
 return vec2(a.x+(p.x-a.x)*mix(b.y<0.?0.:1.,a.y,min(1.,u*6.)),u<=0.?p.y:a.z+b.y*a.w*(b.y<0.?u:1.-pow(1.-u,max(1.,b.x/a.w))));}      // a drip leaves its foot at the pace of the picture, so the place where it starts is not seen
vec2 rd(vec2 p){return along(sA_,sB_,p);}
// contour distance, the frame counts as a border
float subD(vec2 e){vec2 u=vec2(1,asp),b=clamp(e,vec2(0),u),g=min(e,u-e);return min(textureLod(tF,b/u,0.).r,min(g.x,g.y));}
// how far along y until the subject begins (w 1) or ends (w -1); 9: not within mx
float go(vec2 o,float v,float w,float mx){float t=0.,D=subD(o)*w;for(int i=0;i<20;i++){float q=t+max(-D,.003),E=subD(o+vec2(0,v*q))*w;if(E>0.)return mix(t,q,D/min(D-E,-1e-6));if(q>mx)return 9.;t=q;D=E;}return 9.;}
bool rim_(float y){return y<.005||y>asp-.005;}
// how far a foot may go in before it touches the heart
float upTo(vec2 e,float i,float S){vec2 h=e-uH;float r=uHr*1.25,a=h.y*S,b=r*r-h.x*h.x;return b<=0.||a<0.?i:min(i,max(.004,a-sqrt(b)));}
// FLAMES. p a place, tw 0 the subject, 1 and 2 its twins. A few pointed tongues with the contour left alone between them;
// each is a bundle of columns 1/360 to 1/90 wide that start inside the body, solid at first, then grain and a few letters
float tongue(float x,float tw){float T=uTg;float i=floor(x/T),b=0.;for(int n=-1;n<2;n++){float k=i+float(n),h=h1(vec3(k,tw,421)),c=(k+.5+(h1(vec3(k,tw,422))-.5)*.7)*T,w=T*mix(.46,.76,h1(vec3(k,tw,423)));float q=mix(.9,.56,HAS);if(h<q)b=max(b,mix(1.,.40,h/q)*(1.-pow(min(1.,abs(x-c)/w),1.5)));}return b;}
void flames(vec2 p,float tw,float amount){tB_=vec2(0);float mx=.36*min(1.,asp/.75);if(amount<=0.||HAS<.5&&tw>0.||HAS>.5&&(subD(p)<-mx*amount-.01||subD(p)>.10))return;
 float k=floor(p.x*360.),h=h1(vec3(floor(k/4.),tw,171)),W=h<.16?4.:h<.62?2.:1.,i=floor(k/W)*W,cc=(i+.5*W)/360.,r1=h1(vec3(i,tw,411)),r2=h1(vec3(i,tw,412)),tg=tongue(cc,tw);
 float L=mx*mix(.62,1.,uTg/.105)*clamp(amount*1.3-.42*(1.-tg),0.,1.)*tg*(r1<.12?.25:.50+.50*r1);if(L<.004)return;
 float a=p.y,I=min(.024+.07*r2*tg,uHr*.6);bool ins=subD(vec2(cc,a))>0.,gr=HAS<.5&&ins;        // without a subject the light mass hangs from the frame: the dark ground climbs into it
 float w=gr?-1.:1.,y=!gr&&ins?-go(vec2(cc,a),-1.,-1.,I):go(vec2(cc,a),1.,w,L),e=a+y;if(abs(y)>8.||rim_(e)||subD(vec2(cc,e-.016))*w>-.006)return;
 if(HAS>.5)L*=min(1.,(tw>0.?.80:1.20)*e/mx)*smoothstep(.14,-.04,e-CEN.y*asp)*smoothstep(.003,.016,subD(vec2(cc,e+.028)));   // the upper contour only, where there is a body under it, and never up to the frame
 I=upTo(vec2(cc,e),I,-1.);if(HAS>.5)L*=smoothstep(.008,.022,I);I*=min(1.,L/.10);if(L<.004||y>L||y<-I)return;
 float t=clamp((y/L-.30)/.70,0.,1.);bool on=h1(vec3(floor(scr*min(R.x,900.)),45))<pow(1.-t,1.3);
 if(!on||t>.25){vec2 q=vec2(scr.x/Cu.x,rowOf(scr.y)),b=floor(q),f=q-b;float s=h1(vec3(b,153));if(h1(vec3(b,152))<uLtr*smoothstep(.1,.5,t))on=s<1.3*(1.-t)&&clamp((textureLod(tA,vec2((floor(h1(vec3(b,154))*26.)+clamp(f.x,.015,.985))/89.,f.y),0.).r-.5)*20.*R.x*Cu.x/64.+.5,0.,1.)>.5;}
 if(!on)return;tA_=vec4(cc,0.,e+I,max(I-.013,.001));tB_=vec2(I+L,-1);}
// DRIPS. A few thick runs hang from the lower contour. Each grows out of it in one curve, gets thinner and ends round
void drips(vec2 p,float tw,float amount){tB_=vec2(0);float G=mix(.45,1.,smoothstep(.34,1.,uTg/.105));float D0=subD(p);if(amount<=0.||D0<-.27||D0>.06)return;
 float HM=mix(1.,.44,(G-.45)/.55),W=.044*G,i0=floor(p.x/W),k=.022*min(1.,amount*2.),best=9.;
 for(int n=0;n<2;n++){float i=i0+(n==0?0.:fract(p.x/W)<.5?-1.:1.),h=h1(vec3(i,tw,401)),q0=h1(vec3(i,tw,402)),q1=h1(vec3(i,tw,403));if(h>HM)continue;
  float L=(.035+.05*q1+.17*q0*q0*q0)*mix(.55,1.,G)*clamp((amount*1.4-.5*h/HM)/.9,0.,1.);if(L<.004)continue;
  float cc=(i+.5+(q1-.5)*.5)*W,r=mix(.0055,.0125,q0)*mix(.45,1.,G)*mix(.6,1.,min(1.,L/.05)),x=p.x-cc;if(abs(x)>r+k)continue;
  float a=p.y,I=.026+.03*q1;bool ins=subD(vec2(cc,a))>0.;float y=ins?-go(vec2(cc,a),1.,-1.,I):go(vec2(cc,a),-1.,1.,L+.01),e=a-y;if(abs(y)>8.||rim_(e)||subD(vec2(cc,e+.016*G))>-.006*G)continue;
  if(HAS>.5)L*=smoothstep(.004*G,.016*G,subD(vec2(cc,e-.028*G)))*smoothstep(.012,.04,min(cc,1.-cc));if(L<.004)continue;I=upTo(vec2(cc,e),I,1.)*min(1.,L/.04);if(y>L||y<-I)continue;
  x+=.0035*(vn(vec2(p.y*22.,i*7.3))-.5)*smoothstep(0.,.05,y);
  float re=r*.66,q=r*mix(1.,.66,smoothstep(0.,1.,y/max(L-re,.001)))*sqrt(1.-pow(min(y,0.)/I,2.)),z=y-(L-re),d=z<0.?abs(x)-q:length(vec2(x,z))-re;
  if(D0<=0.){float o=max(k-abs(d+D0),0.)/k;d=min(d,-D0)-o*o*k*.25;if(-D0<d+1e-5&&d>0.)continue;}      // the curve between the contour and the run
  if(d<0.&&d<best){best=d;float C=cc+.009*clamp((subD(vec2(cc+.008,e-.016))-subD(vec2(cc-.008,e-.016)))/.008,-1.,1.);tA_=vec4(C,subD(vec2(C+x*.6,e-.013))>.004?.6:0.,e-I,max(I-.013,.001));tB_=vec2(I+L,1);}}}
void pull(vec2 p,float tw){flames(p,tw,fo.x);
 if(tB_.x<=0.)drips(p,tw,fo.y);
}
// the same for a silhouette: e is a place on the subject it repeats. After it twinAt follows that twin's thread, until wB_ is 0 again
vec2 drip(vec2 e,float tw){wB_=vec2(0);if(!FORM||fo.x+fo.y<=0.)return e;pull(e,tw);wA_=tA_;wB_=tB_;return along(wA_,wB_,e);}
// ---- 3. CELLS. One upright grid for the layout; every material takes its own size: characters (1 or 2 cells), words (LET), blocks (1, 2 or 4 half rows), grain (free)
uniform vec3 uUse;      // is anything here made of words, of blocks, of characters
vec2 id,lf,pc,wi,wf,wpc,bid,bpc; float bz,bh,gn; float th;
void grid(vec2 p){vec2 q=vec2(p.x/Cu.x,rowOf(p.y)),o1=vec2(0,float(tO.y)*Cu.y+oy),h=q*vec2(1,2);
 if(uUse.y>0.){bz=h1(vec3(floor(h/4.),61))<.24?4.:h1(vec3(floor(h/2.),62))<.42?2.:1.;bid=floor(h/bz);bpc=rd(o1+(bid+.5)*bz*vec2(1,.5)*Cu);bh=h1(vec3(bid,63.+bz));}
 id=floor(q);lf=q-id;pc=rd(o1+(id+.5)*Cu);id+=31.;
 if(uUse.z>0.)th=bayer(floor((id+lf)*vec2(2,4)));gn=h1(vec3(floor(p*min(R.x,900.)),41));}
// ---- 4. MARKS. Grain, dots or characters, each at its own size
float cov(float a){return smoothstep(-.02,.02,a*1.04-.02-th)*step(.004,a);}               // dots, 1/360
float grain(float a){return smoothstep(-.05,.05,a*1.1-.05-gn)*step(.004,a);}              // a photocopy's grain, 1/900, never less than a pixel
float glc(float n,vec2 f,float sz,float w){if(sz<.04)return 0.;f=(f-.5)/sz+.5;if(f.x<0.||f.y<0.||f.x>1.||f.y>1.)return 0.;
 return clamp((textureLod(tA,vec2((n+clamp(f.x,.015,.985))/89.,f.y),0.).r-.5)*20.*w*sz/64.+.5,0.,1.);}
// a character that weighs as much as the tone it stands for
float chr(float a){a=(a-.16)/.84;return a<.02?0.:glc(42.+floor(clamp(a,0.,.999)*47.),lf,1.,R.x*Cu.x);}
// large soft areas, so that nothing changes evenly
float area(vec2 p){return clamp((.6*vn(p*3.1+5.)+.4*vn(p*8.3+2.)-.18)/.64,0.,1.);}
// a front that has got as far as a (0..1) through the places in the order of key (0..1), so (0..1) wide
float front(float a,float key,float so){return clamp((a*(1.+so)-key)/so,0.,1.);}
// ================= MATERIALS: shared helpers =================
// a screen grid of any size cs (in widths): cell id, place inside the cell, centre of the cell as the FORM knob sees it
void cellAt(vec2 cs,out vec2 i,out vec2 f,out vec2 c){vec2 q=(scr-vec2(0,oy))/cs;i=floor(q);f=q-i;c=rd(vec2(0,oy)+(i+.5)*cs);}
// contour distance at a place of the photo, in widths: > 0 inside the subject
float inD(vec2 e){return any(lessThan(e,vec2(0)))||any(greaterThan(e,vec2(1,asp)))?-1.:textureLod(tF,e/vec2(1,asp),0.).r;}
// words with air: 0..1 per cell, low values cling together along the row, so "wordKey < density" gives words, not confetti
float wordKey(vec2 i){float w=vn(vec2(i.x*.31+i.y*17.3,i.y*5.17)+3.);return mix(h1(vec3(i,301)),smoothstep(.12,.88,w),.62);}
// capitals; as in the originals the dark end of the alphabet is A, the light end is Z
float capital(vec2 i,vec2 f,float t,float w){return glc(floor(clamp(t*.75+.62*h1(vec3(i,302))-.12,0.,.999)*26.),f,1.,w);}
const vec2 LET=vec2(.0082,.0144);      // a word's cell: 1/122 of the width
// how many cells carry a letter: the photo's darks are full, its lights are empty. This is what draws the subject
float wordDen(float t){return mix(.97,.03,smoothstep(.14,.74,t));}
// the place on the subject that a twin (q: shift, scale) shows here
vec2 twinAt(vec4 q,vec2 p){vec2 cc=CEN*vec2(1,asp);vec2 e=cc+(srx(p)-cc-q.xy)/q.z;return wB_.x>0.?along(wA_,wB_,e):e;}
// words over the whole picture, a: how full
float words(float a){return wordKey(wi)<a?capital(wi,wf,h1(vec3(wi,7)),R.x*LET.x):0.;}
// ---- what is known about this pixel
vec2 gr_;vec4 tl4; float tL,m,tf,T,G,out1; vec2 s; vec3 her=vec3(0);
void look(vec2 p){s=srx(p);vec4 a=tn4(s,0.);m=smoothstep(.36+.16*uEdge,.64+.16*uEdge,a.g);tf=a.b;float cl=log2(1000.*Cu.x);
 if(uUse.x>0.){cellAt(LET,wi,wf,wpc);tL=tn4(srx(wpc),2.6).b;}if(uUse.y>0.)T=tn4(srx(bpc),cl+log2(bz)-.5).b;if(uUse.z>0.)tl4=tn4(srx(pc),cl+.3);
 if(vGr>0.)G=mix(a.r,tn4(s,2.5).r,.75);out1=max(-textureLod(tF,s/vec2(1,asp),0.).r,0.);}
// the photograph as it comes, a little more alive: dull colours gain, strong ones hardly; and a very fine grain in its midtones
vec3 alive(vec3 c){float l=lum(c),a=max(c.r,max(c.g,c.b)),b=min(c.r,min(c.g,c.b));c=clamp(l+(c-l)*(1.+uSat*1.5*(1.-smoothstep(.08,.8,a-b))),0.,1.);
 vec2 q=floor(scr*min(R.x,1500.));return clamp(c+(h1(vec3(q,43))+h1(vec3(q,44))-1.)*uGrain*5.*l*(1.-l)*1.2,0.,1.);}
// the graded photograph, which takes the form too: as ground or as subject. It is the dearest thing on the page, so nobody asks for it where ink covers it
vec3 photo(bool body){
 float lz=log2(max(float(textureSize(tP,0).x)/R.x*(sB_.x>0.?5.:.6),1.));vec3 c=alive(textureLod(tP,s/vec2(1,asp),lz).rgb);
 // on a new ground the last pixels of the subject must not bring the old one along: they take their colour from a little further in
 if(body&&uEdge>0.&&sB_.x<=0.){vec2 u=vec2(1,asp),h=vec2(.002,0);float D=textureLod(tF,s/u,0.).r;if(D<.0036){vec2 g=vec2(textureLod(tF,(s+h.xy)/u,0.).r-textureLod(tF,(s-h.xy)/u,0.).r,textureLod(tF,(s+h.yx)/u,0.).r-textureLod(tF,(s-h.yx)/u,0.).r);c=mix(c,alive(textureLod(tP,(s+normalize(g+1e-6)*(.0036-D))/u,lz).rgb),uEdge);}}
 return grade(c,tf,body);}
// ================= THE CAST: a photo has up to four figures, and each can play its own part =================
// uFg: how deep inside each figure a place is, in widths (> 0 inside), one figure per channel. One look tells whose pixel this is, where its edge runs and how far the others are.
// With one figure (uN 1) there is one role and nothing here is read.
uniform sampler2D uFg;uniform int uEf; uniform float uCast; uniform vec4 P1[4],P2[4],P3[4],P4[4],uGl,uCg,uEq; uniform vec4 uInk[4];   // uInk: the figure's ink, and how far it has replaced the common one | uGl, uCg: light round paper and round photocopies | uEq, uEf: the echo's shift and its figure
vec4 r1,r2,r3,r4,fD; vec3 rInk; int fg=0;
#define vPap r1.x
#define vLet r1.y
#define vSh r1.z
#define vCopy r1.w
#define vPat r2.x
#define vTherm r2.y
#define vCode r2.z
#define vFlatW r2.w
#define vSil r3.x
#define vGold r3.y
#define vHue r3.z
#define vAcc r4.x
#define vDress r4.y
void role(int i){fg=i;r1=P1[i];r2=P2[i];r3=P3[i];if(uN>1)r4=P4[i];rInk=uN<2?FIGURE:uInk[i].a>=1.?uInk[i].rgb:mix(FIGURE,uInk[i].rgb,grain(front(uInk[i].a,area(scr2*1.3+4.),.15)));}
vec4 figD(vec2 e){return textureLod(uFg,e/vec2(1,asp),0.);}
// a sorted run belongs whole to the figure it starts from
vec4 mine(vec2 e){return figD(e);}
int first(vec4 d){vec2 a=max(d.xz,d.yw);return a.x>=a.y?(d.x>=d.y?0:1):(d.z>=d.w?2:3);}
// flat ink spreads from the subject outwards, by large areas; its edge dissolves in grain, wide (so) or narrow
float flood(float a,float so){if(a<=0.)return 0.;return grain(front(a,.62*clamp(out1/dMax,0.,1.)+.38*area(scr2),so));}
// ================= FIGURES (originals 1, 7, 9, 10) =================
// q the twin; body, mark: its flat ink and what is written on it; k 0..1 how much of the material has arrived
vec3 twinCode(vec3 body,vec3 mark,vec4 q,float k){vec2 i,f,p;cellAt(Cu,i,f,p);if(k<1.&&wordKey(i+77.)>=k)return body;
 float t=tn4(twinAt(q,p),2.).b+.10*(h1(vec3(floor(i.x/4.+.5*mod(i.y,2.)),i.y,332))-.5),r=h1(vec3(i,333));
 float n=t<.50?36.:t<.59?(r<.55?36.:39.):t<.68?(r<.5?38.:39.):t<.77?40.:t<.90?41.:34.;return mix(INK,PAPER,glc(n,f,1.06,R.x*Cu.x)*(n<36.5?.72:1.));}
// blocks 1/45, some of them broken in four; their contour is made of blocks too
vec4 twinBlocks(vec3 body,vec3 mark,vec4 q,float k,float a){vec2 cs=vec2(1./45.,1./60.),i,f,p;cellAt(cs,i,f,p);if(k<1.&&wordKey(i+41.)>=k)return vec4(body,a);
 vec4 t4=tn4(twinAt(q,p),4.);if(t4.g<.93||h1(vec3(i,342))<.18){cs*=.5;cellAt(cs,i,f,p);t4=tn4(twinAt(q,p),3.);}if(t4.g<.5)return vec4(body,0);
 vec2 g=floor((scr-vec2(0,oy))/vec2(1./360.));float ck=mod(g.x+g.y,2.),t=t4.b+(ck-.5)*.09;vec3 v=t<.24?INK:t<.47?mix(INK,body,.55):t<.70?body:PAPER;
 if(t4.b>.29&&t4.b<.43){vec2 i2,f2,p2;cellAt(LET*1.25,i2,f2,p2);if(wordKey(i2)<.5)v=mix(v,PAPER,.62*capital(i2,vec2(1.-f2.x,f2.y),t,R.x*LET.x*1.25));}
 return vec4(v,1);}
// ================= ECHO (original 5) =================
// c the untouched photo, q the twin, amount 0..1: the outline is written character by character, inner edges last. ink: the colour of the light
// the echo follows one figure when there are several
float inE(vec2 e){float D=inD(e);return uN<2||D<-.9?D:mix(D,figD(e)[uEf],uCast);}
float echoCell(vec2 e,float h){float D=inE(e);if(D<-.0036)return 0.;
 if(D<.0036)return h<.86?1.:.5;                                                    // the contour: heavy, with a breath here and there
 vec2 u=vec2(1,asp),d=vec2(.008,0);float gx=textureLod(uTn,(e+d.xy)/u,2.6).b-textureLod(uTn,(e-d.xy)/u,2.6).b,gy=textureLod(uTn,(e+d.yx)/u,2.6).b-textureLod(uTn,(e-d.yx)/u,2.6).b;
 float g=length(vec2(gx,gy));return D<.012?0.:g>.46&&h<.6?.7:step(.30+.62*h,g*1.35+.09)*.4;}   // inner edges: light, and few
vec3 echo(vec3 c,vec4 q,float amount,vec3 ink){if(amount<=0.)return c;
 float D0=inE(twinAt(q,scr2));if(D0<-.03)return c;
 float line=1.,glow=0.;
 {vec2 i,f,p;cellAt(Cu,i,f,p);
  // the four nearest characters shine on what is around them; the outline is written in stretches, contour first
  vec2 o=floor(f-.5);float w0=0.,h0=0.;for(int n=0;n<4;n++){vec2 j=o+vec2(n&1,n>>1),d=(f-.5-j)*Cu;float h=h1(vec3(i+j,311)),w=echoCell(twinAt(q,rd(vec2(0,oy)+(i+j+.5)*Cu)),h);
   {float k=.55*smoothstep(.12,.88,vn((i+j)*vec2(.09,.16)+5.))+.45*h1(vec3(i+j,313));w*=smoothstep(0.,.06,amount*1.06-(w>.45?.62*k:.38+.62*k));}if(j==vec2(0)){w0=w;h0=h;}glow+=w*w*exp(-dot(d,d)/.000026);}
  c=mix(c*(1.-.74*smoothstep(.3,.7,lum(c))*min(1.,glow*1.5)),ink,clamp(glow*.42,0.,.55)*line);   // on a light photograph the light needs a little shadow under it
  float n=w0>.9?41.:w0>.6?38.:w0>.45?(h0<.93?38.:36.):h0<.12?37.:36.;if(w0>.03)c=mix(c,ink,glc(n,f,1.14*smoothstep(0.,.3,w0)*line,R.x*Cu.x));}
 return c;}
// ================= THERMAL (original 6) =================
// c      colour underneath: returned as it is outside the subject
// amount 0..1; every block changes over at its own moment
// uses LOUD, DEEP, INK only: the six colours turn with the colour knob
float hBand(float t){return t<.16?0.:t<.38?1.:t<.62?2.:t<mix(.71,.655,uBig)?3.:t<mix(.78,.685,uBig)?4.:5.;}      // ink, deep, loud, then two narrow warm and cool rims round the cold heart
vec3 hInk(float b){if(b<.5)return INK;vec3 hL=mix(LOUD,SECOND,vHue),L=toLab(hL),D=toLab(DEEP);float gy=1.-smoothstep(.02,.07,length(L.yz));L.yz+=gy*uCool*.085;D.yz-=gy*uCool*.045;if(b<1.5)return toRgb(vec3(max(D.x,.27),D.yz*1.15));float du=smoothstep(.75,.95,gB.x);if(b<2.5&&du<=0.)return hL;   // du: the photo itself is printed in LOUD, so the wide band turns aside from it
 float C=clamp(length(L.yz),.02,.19),h=atan(L.z,L.y),l=b<3.5?.84:b<4.5?.60:.66;if(b<2.5){vec3 w=vec3(.70,C*.95*vec2(cos(h+.62),sin(h+.62)));return toRgb(mix(L,w,du));}h+=b<3.5?1.05:b<4.5?-1.05:-2.5;C*=b<3.5?.9:b<4.5?1.:.72;return toRgb(vec3(l,C*cos(h),C*sin(h)));}
float heat(float x){vec4 q=uHeat[fg];return x<q.x?.16*x/max(q.x,.01):x<q.y?mix(.16,.38,(x-q.x)/(q.y-q.x)):x<q.z?mix(.38,mix(.71,.655,uBig),(x-q.y)/(q.z-q.y)):mix(mix(.71,.655,uBig),.95,(x-q.z)/(q.w-q.z));}   // counted levels: ink 12%, deep 28%, loud 32%, the rest warm rim and cold
vec4 hAt(vec2 p,float lod){return tn4(srx(p),lod);}
vec3 thermal(vec3 c){if(!WARM)return c;float amount=vTherm;if(uN<2){if(amount<=0.)return c;}else if(P2[0].y+P2[1].y+P2[2].y+P2[3].y<=0.)return c;
 const float U=1./180.;vec2 o=vec2(0,oy),q=(scr-o)/U,b;if(uN>1){role(first(mine(srx(rd(o+(floor(q)+.5)*U)))));amount=vTherm;if(amount<=0.)return c;}float z=uBig>.5?8.:4.,lod=uBig>.5?5.4:5.;vec4 t;float tr=0.;vec2 b0=vec2(-1e9);      // tr: part of the slow light is taken away, so heat follows the form
 for(int l=uBig>.5?-1:0;l<3;l++){b=floor(q/z);vec2 cc=o+(b+.5)*z*U;if(b0.x<-1e8){b0=vec2(0);vec4 w=hAt(rd(cc),lod+2.6);tr=uSlow*(w.b-.5)*step(.02,w.g);}t=hAt(rd(cc),lod);t.b=heat(t.b-tr);if(l==2)break;
  float bn=hBand(t.b),keep=h1(vec3(b,321+l)),same=0.;for(int n=0;n<4;n++){vec4 v=hAt(rd(cc+(vec2(n&1,n>>1)-.5)*z*.55*U),lod-1.);same+=step(.9,v.g)*(hBand(heat(v.b-tr))==bn?1.:keep<.16?1.:0.);}
  if(same>3.5)break;z*=.5;lod-=1.;}
 if(t.g<.5)return c;bool rim=false;if(z<2.&&hBand(t.b)<2.5){vec2 a=fract(q),w=vec2(a.x<.5?-1.:1.,a.y<.5?-1.:1.);vec2 k=step(vec2(.28),abs(a-.5));   // a thin warm line where the body ends
  rim=(k.x>0.&&hAt(rd(o+(b+vec2(.5+w.x,.5))*U),lod).g<.5)||(k.y>0.&&hAt(rd(o+(b+vec2(.5,.5+w.y))*U),lod).g<.5);}if(amount<1.){vec2 a=floor(q/4.);if(.62*smoothstep(.12,.88,vn(a*.21+9.))+.22*h1(vec3(a,326))+.16*h1(vec3(b,z+323.))>=amount)return c;}   // neighbouring blocks turn at about the same time
 float bn=hBand(t.b);vec3 v=hInk(bn);
 float d=tn4(s,0.).a-t.a;                                                          // the photo's texture stays inside
 v=toRgb(toLab(v)+vec3(d*(bn>3.5?.85:.42),0,0));
 vec2 g=abs(fract(q)-.5);if(bn>1.5&&bn<3.5)v*=1.-.10*smoothstep(.34,.46,max(g.x,g.y));
 if(rim)v=hInk(3.);
 if(bn>4.5){vec2 i,f,p;cellAt(LET*.86,i,f,p);if(wordKey(i)<.62)v=mix(v,toRgb(toLab(v)*vec3(.68,1,1)),capital(i,f,h1(vec3(i,7)),R.x*LET.x*.86));}
 return v;}
// ================= PRINT GROUND (original 9) =================
// large areas (about a third of the width) go flat; between them the ink breaks into 1/1000 grain and lets the darkened photo through
// x: how much of the ink covers this place; y: how dark the photo is under it
vec2 printCover(){
 vec2 q=s;float n=.66*vn(q*2.3+11.)+.22*vn(q*5.7+5.)+.12*vn(q*21.+2.),g=tn4(s,4.5).r;
 float a=.20*(g-.5)-(n-.5)*2.1+1.15*dot(s/vec2(1,asp)-.5,uPrint.yz)-uPrint.x;       // > 0: flat ink. uPrint: where the ink stops, and the side that keeps less photo (JS, printAt)
 float cover=.62*smoothstep(-.56,-.04,a)*smoothstep(-.60,-.2,a)+.38*smoothstep(-.03,.05,a+.09*(vn(scr*130.)-.5));
 return vec2(smoothstep(-.10,.10,cover*1.2-.1-h1(vec3(floor(scr*1000.),351))),mix(1.,mix(.84,1.,min(1.,vGr*3.)),smoothstep(-.85,-.2,a)));}
// ---- GROUND
vec3 ground(){float fl=vFlat>0.?flood(vFlat,mix(.35,.08,smoothstep(.6,1.,vFlat))):0.;vec2 pr=vPrint>0.?printCover():vec2(0,1);vec3 c=FLAT;if(pr.x>=1.)return c;
 if(fl<1.){c=photo(false);
  // shade: the lights go flat, the darks stay as a photocopy, ink dissolving in fine grain
  if(vGr>0.){c=mix(c,LITE,grain(front(vGr,mix(.6*clamp(out1/dMax,0.,1.)+.4*area(scr2),1.-G,.5),.25)));c=mix(c,INK,grain(smoothstep(-.03,.25,vGr*.62-.13-G)));}
  if(fl>0.)c=mix(c,FLAT,fl);}
 return vPrint>0.?mix(c*pr.y,FLAT,pr.x):c;}
// ================= STREAM: a current that goes round the subject, cut out of ink =================
// place 0 is the stream, -1 the shade print (the lines dissolve into its grain), 1 the silhouettes (inside them the lines swell until they close, outside they starve).
// mixB.y: from a few broad shapes to many lines. vTear: how torn and dry their edges are. vOver: the shapes lie on the photograph instead of on paper.
uniform sampler2D kF,kS; uniform vec2 kN,kP; uniform float kFar;
const float FM_U=.07;
float klum(vec2 p,float w){return lum(textureLod(tP,p/R,max(0.,log2(w/R.x*float(textureSize(tP,0).x)))).rgb);}
float kst(float l){float t=clamp((l-GR.x)/max(.05,GR.y-GR.x),0.,1.);return clamp(t<GR.z?.5*t/GR.z:.5+.5*(t-GR.z)/(1.-GR.z),0.,1.);}
vec2 place(vec2 q){return srx(q)*R.x;}
float field(vec2 p){return dot(p/R.x-kP.yx,kN)+dot(textureLod(kS,p/R,0.).yx,kN);}
// p is this pixel's place in photo pixels
vec3 family(vec2 p){float Bb=mixB.y,bl=R.x*Cu.x,on=min(1.,A*8.);if(A<=0.)return ground();vec2 pw=p/R.x;vec3 k0=textureLod(kS,p/R,0.).xyz;
 // it spreads outwards from the subject, by large areas
 float so=.16,Fr=grain(front(min(1.,A*1.2),.70*clamp(-k0.z*R.x/kFar,0.,1.)+.30*area(scr2),so)),cover=max(Fr,fX*fX);
 vec3 g=vec3(0);if(cover<1.||vOver>0.||fX>0.||m>0.)g=ground();if(cover<=0.)return g;
 float f=dot(pw-kP.yx,kN)+dot(k0.yx,kN),gx=(field(p+vec2(bl,0))-f)/bl,gy=(field(p+vec2(0,bl))-f)/bl,gc=max(length(vec2(gx,gy))*R.x,.02),gu=gc/R.x/FM_U,dk=1.-kst(klum(p,bl*2.2)),far=smoothstep(.02,.34,-k0.z);
 // how fine: each unit splits every line in two. Broad far away, fine near the subject, never closer than 4 cells
 float L=min(mix(.3,2.6,Bb)+mix(.7,-.9,far)-log2(clamp(gc,.06,1.6)),-log2(gu*bl*4.)),n=floor(L),s2=smoothstep(.03,.97,L-n),v=f/FM_U*exp2(n),zz=1./(gu*exp2(n)),x=fract(v);
 float t=min(mix(-.12,1.02,smoothstep(.05,.95,dk))+.34*(vn(pw*vec2(23,29))-.5),.90)*on;                  // blank in the lights: lines end there
 // many lines (Bb high) are drawn by hand: every line swells, starves, breaks and runs into the next at its own places; the lights stay empty. A line keeps its name when the others split
 float ue=smoothstep(-.3,.5,Bb)*(1.-fU),al=dot(pw,vec2(kN.y,-kN.x)),t1=t,t2=t;if(ue>0.){float k1=floor(v+.5)*exp2(-n),k2=(floor(v)+.5)*exp2(-n),lt=.55*smoothstep(.62,.25,dk)+.5*smoothstep(.56,.80,area(pw*1.4+7.));
  t1+=ue*(1.7*(vn(vec2(al*7.+k1*37.7,k1*53.3))-.5)+.35*(vn(vec2(al*31.,k1*91.7))-.5)-lt);t2+=ue*(1.7*(vn(vec2(al*7.+k2*37.7,k2*53.3))-.5)+.35*(vn(vec2(al*31.,k2*91.7))-.5)-lt);}
 float rg=(.6*vn(pw*330.)+.4*vn(pw*900.)-.5)*mix(.8,3.2,vTear)*R.x/900.;                                    // the torn edge, in pixels
 float w1=.5*t1*(1.-.5*s2),w2=.25*t2*s2,e1=(w1-abs(fract(v+.5)-.5))*zz+rg,e2=(w2-abs(x-.5))*zz+rg,e=max(w1>.01?e1:-9.,w2>.01?e2:-9.);
 float ink=clamp(e+.5,0.,1.);if(vTear>0.)ink*=grain(clamp(1.-vTear*1.5*vn(pw*vec2(60,190)+3.)*(1.-smoothstep(0.,bl*2.2,e))*smoothstep(1.,.35,dk),0.,1.));   // dry ink breaks up along its edge
 if(TWINS&&fU>0.){vec2 cc=CEN*vec2(1,asp),e0=srx(scr2)-cc;float kA=step(0.,textureLod(tF,drip(cc+(e0-gh[0].xy)/gh[0].z,1.)/vec2(1,asp),0.).r),kB=step(0.,textureLod(tF,drip(cc+(e0-gh[1].xy)/gh[1].z,2.)/vec2(1,asp),0.).r)*(1.-kA),k=front(fU,.7*area(scr2)+.3*vn(scr2*40.),.12);ink=mix(ink,kA,grain(k));wB_=vec2(0);}
 vec3 pg=mix(PAPER,g,grain(front(vOver,1.-.6*area(scr2)-.4*dk,.3))),r=mix(pg,INK,ink*mix(1.,.84,vOver));
 // the current: a loud band with the photograph's darks in it, and a few words
 float bed=FM_U*mix(.80,.46,clamp(Bb,0.,1.))*(1.-smoothstep(0.,.8,fX))*(1.-smoothstep(.1,.75,fU))*(1.-smoothstep(0.,.8,vOver)),cu=bed>0.?clamp((bed-abs(f))/max(gc/R.x,1e-6)+rg*1.6+.5,0.,1.)*min(1.,bed*60.):0.;
 if(cu>0.){vec3 lo=mix(LOUD,mix(LOUD,INK,.6),grain(clamp(.72-1.35*kst(klum(p,1.2)),0.,1.)));float w=h1(vec3(floor(wi.x/9.+h1(vec3(wi.y,3,91))),wi.y,92));if(w<.16&&fU<=0.&&fX<=0.)lo=mix(lo,PAPER,words(.55));r=mix(r,lo,cu);}
 if(fX>0.)r=mix(r,g,grain(front(fX,area(scr2),.45)));
 return mix(g,mix(r,g,m),cover);}
// ---- TWINS: the subject's own outline, cut clean, moved aside. Each is made of its own material
vec3 twins(vec3 c){vec3 g0=c;
 for(int i=1;i>=0;i--){vec4 q=gh[i];if(q.w<=0.)continue;wB_=vec2(0);vec2 e=drip(twinAt(q,scr2),float(i+1));
  float D=inD(e)*q.z,k=clamp(D*R.x+.5,0.,1.),a=k;bool one=i==0;float blk=one?0.:vBlk;
  if(vGlow>0.&&D<0.){if(one)c=mix(c,g0,vGlow*step(-.0035,D));vec2 b=clamp(e,vec2(0),vec2(1,asp));float g=(min(inD(b),0.)-distance(e,b))*q.z;c=mix(c,PAPER,vGlow*(.45*exp(g/.004)+.22*exp(g/.014)));}   // light round the paper; a line of photograph between the two
  if(k<=0.&&!(blk>0.&&D>-.02))continue;
  vec3 col=one?mix(TWIN,INK,grain(front(vWarm,area(scr2*1.7+3.),.12))):PAPER;bool dark=lum(col)<.22;float b=one?vBody:1.;
  if(b<1.)b=grain(front(b,.5*area(scr2*1.6)+.5*tn4(e,2.5).b,.2));
  vec3 v=mix(c,col,b);
  if(one&&vGty>0.){vec2 id,f,p;cellAt(LET,id,f,p);float t=tn4(twinAt(q,p),2.6).b;bool li=dark||b<.5;if(wordKey(id)<wordDen(li?1.-t:t)&&h1(vec3(id,314))<vGty*1.1)v=mix(v,li?PAPER:INK,capital(id,f,t,R.x*LET.x));}
  if(one&&vChar>0.)v=mix(v,twinCode(v,PAPER,q,vChar*1.02),b);
  if(blk>0.){vec4 w=twinBlocks(v,INK,q,blk*1.02,k);v=w.rgb;a=w.a;}
  c=mix(c,v,a);}
 return c;}
// ---- SUBJECT
// the picture divided in places of 15 x 8 cells, which move with it
bool spot(out ivec2 r,out vec2 u){vec2 tq=vec2(s.x/Cu.x,rowOf(s.y))/vec2(tS_),bt=floor(tq);u=tq-bt;r=ivec2(bt);return !(any(lessThan(bt,vec2(0)))||any(greaterThanEqual(bt,vec2(tN))));}
// is the word's letter of this pixel wholly inside place r?
// J: sides (left, right, up, down) where the place goes on into its neighbour
bool whole(ivec2 r,bvec4 J){vec2 d=vec2(srx(wpc).x/Cu.x,rowOf(srx(wpc).y))-(vec2(r)+.5)*vec2(tS_),h=vec2(tS_)*.5-LET*.5/Cu;return(J.x||d.x>-h.x)&&(J.y||d.x<h.x)&&(J.z||d.y>-h.y)&&(J.w||d.y<h.y);}
// a patchwork: every place of the subject in another material, all of them light, the heart as it was
vec3 patchwork(vec3 c){ivec2 r;vec2 u;if(!spot(r,u))return c;vec4 q=texelFetch(uTl,r+ivec2(0,2*tN.y),0);int k=int(q.z);float on=clamp((vPat*1.05-.8*q.w)/.25,0.,1.);if((q.w*7.-floor(q.w*7.)<.5?u.x:u.y)>=on)return c;
 float t=tl4.b;vec3 v=c,tint=mix(PAPER,toRgb(rmp(xr,.62)),.34);
 if(k==0)v=mix(PAPER,INK,chr(1.02-.80*t));
 else if(k==1){vec2 z=vec2(90,150),b=floor(s*z);float w=textureLod(uTn,(b+.5)/z/vec2(1,asp),2.5).b/max(.05,textureLod(uTn,(b+.5)/z/vec2(1,asp),2.5).g);v=h1(vec3(floor((b.x+floor(5.*h1(vec3(b.y,1,72))))/3.),b.y,71))*.8+.1<.86-w?INK:PAPER;}
 else if(k==2)v=mix(tint,INK,cov(clamp(.70-.95*tf,0.,1.)));
 else if(k==3)v=mix(mix(LOUD,PAPER,.62),mix(INK,LOUD,.3),grain(smoothstep(.55,.12,tf)));
 else if(k==4)v=T<.22?INK:T<.42?mix(PAPER,INK,.5):T<.7?tint:PAPER;
 else if(k==5)v=mix(PAPER,INK,whole(r,bvec4(false))?step(wordKey(wi),wordDen(tL))*capital(wi,wf,tL,R.x*LET.x):0.);
 if(k<6){float D=(uN<2?inD(s):mix(inD(s),fD[fg],uCast))-.0034;v=mix(v,hInk(3.),clamp(.5-D*R.x,0.,1.));vec2 eg=min(u,1.-u)*vec2(tS_)*Cu*R.x;v=mix(v,mix(INK,LOUD,.6),.55*(1.-smoothstep(.6,1.4,min(eg.x,eg.y))));}
 return v;}
vec3 subject(){
 // ink from the lights down, by blocks: how much of it is here
 float a=vPap*1.12,pap=0.;if(PAP&&vPap>0.)pap=vPap>=1.?1.:clamp((a-1.+mix(tn4(s,2.).b,tf,.35))*40.+.5,0.,1.);vec3 c=her;
 if(pap<1.){
  if(SHADES&&vSh>0.){float t=clamp(tf+(gn-.5)*.16,0.,.999);c=mix(c,mix(toRgb(rmp(sr,floor(t*5.)/4.)),her,smoothstep(.55,.75,tf)),grain(front(vSh,tf,.25)));}
  // photocopy
  if(COPY&&vCopy>0.)c=mix(c,mix(INK,PAPER,grain(smoothstep(.22,.62,tf))),grain(front(vCopy,area(scr2),.2)));
  // in a cast: the photograph with a few words in the second ink
  if(GOLD&&vGold>0.){c=mix(c,c*.76,vGold*smoothstep(.25,.75,lum(c)));if(wordKey(wi)<vGold*.72*smoothstep(.34,.82,tL))c=mix(c,lum(SECOND)<.35?PAPER:SECOND,capital(wi,wf,tL,R.x*LET.x));}
  // a dark seam where the ink stops
  float e=a-(1.-T);if(PAP&&vPap>0.&&e<0.&&e>-.075*min(1.,vPap*4.)*(1.-vPap*vPap))c=mix(INK,LOUD,step(.52,vn(scr2*9.+7.)));}
 // words where it is dark, and the deepest darks as cut shapes
 if(PAP&&pap>0.){vec3 c0=c;c=mix(rInk,INK,grain(smoothstep(.20,.10,tf)));float tw=clamp((tL-1.+a)/min(a,1.),0.,1.);if(vLet>0.&&(wordKey(wi)<wordDen(tw*.9+.06)*vLet))c=mix(c,INK,capital(wi,wf,tL,R.x*LET.x));c=mix(c0,c,pap);}
 // in a cast: one ink in the shadows only, in blocks, by large areas; or all the darks in blocks of ink and black, and the lights (skin, faces) left as they are
 if(ACCENT&&vAcc>0.&&T<vAcc*(.13+.30*area(srx(bpc)*1.9+9.)))c=rInk;
 if(ACCENT&&vDress>0.){float t=T-.12*(bh-.5);if(t<vDress*.52)c=t<.20*vDress?INK:mix(rInk,INK,.45*cov(clamp(.75-1.5*tl4.b,0.,1.)));}
 // in a cast: light characters on black; a clean flat ink, with words on it or not
 if(CODE&&vCode>0.)c=twinCode(c,PAPER,vec4(0,0,1,1),vCode*1.02);
 if(SIL&&vSil>0.){bool li=lum(rInk)<.30;vec3 v=rInk;if(vFlatW>0.&&wordKey(wi)<wordDen(li?1.-tL:tL)*.85*vFlatW)v=mix(v,li?PAPER:INK,capital(wi,wf,tL,R.x*LET.x));c=mix(c,v,grain(front(vSil,area(scr2*1.6),.2)));}
 if(PATCH&&uN<2&&vPat>0.)c=patchwork(c);
 return c;}
// every pixel belongs to one figure; only on the line between two of them both are painted, to keep it clean
vec3 figures(){if(uN<2){if(vPap<1.)her=photo(true);return subject();}
 vec4 d=fD;int a=first(d);float da=d[a];d[a]=-9.;int b=first(d);float t=(da-d[b])*.5*R.x,k=clamp(t+.5,0.,1.);
 if(P1[a].x<1.&&P3[a].x<1.||t<1.5+.0011*R.x)her=photo(true);      // a figure of flat ink needs no photograph, but for its edge with the next
 vec3 v=vec3(0);for(int i=0;i<2;i++){if(i==1&&k>=1.)break;role(i==0?a:b);v+=subject()*(k>=1.?1.:i==0?k:1.-k);}
 if(PATCH&&(P2[a].x>0.||k<1.&&P2[b].x>0.)){bool pa=P2[a].x>0.,pb=P2[b].x>0.;role(pa?a:b);v=mix(v,patchwork(v),pa&&pb?1.:pa?k:1.-k);}role(a);      // the patchwork is long: written once, outside the loop

 float two=min(P3[a].x,P3[b].x);if(SIL&&two>0.)v=mix(v,her,min(two,1.)*clamp(1.5+.0011*R.x-t,0.,1.));      // two flat ones side by side keep a line of photograph between them
 return v;}
// the light of a paper figure, or the spray of a photocopy, falls on whatever is round it: ground and neighbours
vec3 light(vec3 c){vec4 o=min(fD,0.),w=1.-step(vec4(0),fD),g=w*uGl*(.45*exp(o/.004)+.22*exp(o/.014)),h=w*uCg*.9*exp(o/.010);
 c=mix(c,PAPER,clamp(max(max(g.x,g.y),max(g.z,g.w)),0.,1.));return mix(c,PAPER,grain(max(max(h.x,h.y),max(h.z,h.w))));}
// ================= QUIET ELEMENTS: tone ink (right), contour (down) =================
// qA: how much of tone, contour. Every ink is chosen in JS (inks) against what lies under it: one per element, the same all over the picture
// kF: r the turn in which the ink reaches each place of the subject, g the distance to the subject without its small holes
uniform vec2 qA,qM;uniform vec3 qTone,qLine;      // qM how flat the ground is, how high the ink rises
// 1. TONE INK: the subject dipped in ink. c what is there. Without a subject: the foreground
vec3 toneInk(vec3 c,float amount){if(amount<=0.)return c;
 vec2 z=sB_.x>0.?srx(scr):s,u=vec2(1,asp),h=vec2(.004,0);float r=textureLod(kF,z/u,0.).r,o=amount*(qM.y+.012)-.012;if(r>o+.08)return c;
 if(sB_.x>0.)o-=.10*(1.-smoothstep(0.,.022,inD(z)));                                             // on a flame the ink stays on the body
 vec2 g=vec2(textureLod(kF,(z+h.xy)/u,0.).r-textureLod(kF,(z-h.xy)/u,0.).r,textureLod(kF,(z+h.yx)/u,0.).r-textureLod(kF,(z-h.yx)/u,0.).r)/.008;
 float e=(o-r)/max(length(g),.5)+.0024*(vn(z*vec2(150,210))-.5),a=grain(smoothstep(-.0009,.0013,e));      // how far inside the ink, in widths: a clean, dry edge
 // the photo's own drawing stays on the ink: what is darker than its surroundings is printed on it, so that feathers, folds and dials can still be read
 float n=float(textureSize(tP,0).x),far=lum(textureLod(tP,z/u,log2(n*.03)).rgb),q=(far-lum(textureLod(tP,z/u,log2(max(n*.0016,n/R.x*.6))).rgb))/(far+.10),k=smoothstep(.10,.34,q)*(1.-vPap);
 vec3 ink=mix(qTone,lum(qTone)>.30?INK:mix(LOUD,PAPER,.3),k*.9);
 return mix(c,mix(ink,INK,vPap*smoothstep(.45,.25,lum(c))),a*mix(.66,1.,max(step(.5,HAS),qM.x)));}                                    // letters stay on top of it
// 2. CONTOUR. The distance to the group (the subject and its twins), in widths, > 0 inside. A twin that is still arriving counts little by little
float shut(vec2 e){vec2 u=vec2(1,asp),q=clamp(e,vec2(0),u);float d=textureLod(kF,q/u,0.).g,o=distance(e,q);return o>0.?-length(vec2(min(d,0.),o)):d;}      // beyond the photo there is no subject
float grp(vec2 p){float d=shut(srx(p)),tw=mixF.x>.5?fU:1.;if(TWINS&&vEcho<.5&&tw>0.)for(int i=0;i<2;i++)if(gh[i].w>0.)d=max(d,shut(twinAt(gh[i],p))*gh[i].z-.12*(1.-min(1.,gh[i].w)*tw));return d;}
// a hairline that climbs in steps round everything nearer than o. cs: its step; w: its width
float stepLine(vec2 cs,float o,float w,out vec2 i,out vec2 f,out float edge){vec2 q=(scr-vec2(0,oy))/cs;i=floor(q);f=q-i;float a=grp(vec2(0,oy)+(i+.5)*cs),e=9.;edge=0.;
 for(int n=0;n<4;n++){vec2 d=n==0?vec2(1,0):n==1?vec2(-1,0):n==2?vec2(0,1):vec2(0,-1);if((grp(vec2(0,oy)+(i+.5+d)*cs)>-o)!=(a>-o)){edge=a>-o?1.:edge;vec2 g=(d*.5+.5-f)*cs;e=min(e,abs(n<2?g.x:g.y));}}
 return clamp((w*.5-e)*R.x+.5,0.,1.);}
vec3 contour(vec3 c,float amount){if(amount<=0.)return c;float D=grp(scr);if(D>.006||D<-.085)return c;
 // the first line is drawn by hand, close to the edge. It arrives in stretches that swell and join
 float px=1./R.x,w=max(.0040*(.8+.5*vn(s*34.)),px*1.5)*smoothstep(0.,.35,amount*1.5-.55*vn(s*9.+3.)),d=abs(D+.0058+.0012*(vn(s*60.)-.5)),k=w<px*.3?0.:clamp((w*.5-d)*R.x+.5,0.,1.),halo=clamp((w*.5+px*1.3-d)*R.x+.5,0.,1.)*step(px*.3,w);
 vec2 i,f;float ed,a2=clamp((amount-.25)/.43,0.,1.),a3=clamp((amount-.58)/.42,0.,1.);
 // then a hairline in steps with a few signs on it, then a wider one
 if(a2>0.&&D<-.008&&D>-.050){float q=stepLine(Cu*1.5,.023,max(.0021,px*1.05),i,f,ed);if(ed>.5&&h1(vec3(i,401))<.10)q=glc(h1(vec3(i,402))<.6?41.:39.,f,1.,R.x*Cu.x*1.5);k=max(k,q*step(smoothstep(.12,.88,vn(i*.11+21.))*.9+.05,a2));}
 if(a3>0.&&D<-.025)k=max(k,stepLine(Cu*2.5,.050,max(.0015,px*1.05),i,f,ed)*step(smoothstep(.12,.88,vn(i*.17+41.))*.9+.05,a3));
 float near=1.-smoothstep(.10,.22,distance(toLab(c),toLab(qLine)));                              // where the ground has the line's own colour, a hair of the opposite one beside it
 return mix(mix(c,lum(qLine)>.5?INK:PAPER,halo*near*.8),qLine,k);}
// in front of everything: the ink on the subject, and the line
vec3 quietFront(vec3 c){if(!QUIET)return c;float k=HAS>.5?m:1.;if(k>0.)c=mix(c,toneInk(c,qA.x),k);return contour(c,qA.y);}
vec3 under(){role(0);if(uN>1)fD=mine(s);vec3 st;bool bd=BANDS&&mixF.x>.5&&fU<1.,tw=TWINS&&(gh[0].w>0.||gh[1].w>0.);
 // inside the subject the ground is not seen
 if(m<1.){if(!bd||fU>.7){st=ground();if(tw){st=twins(st);wB_=vec2(0);}if(COPY&&uN<2&&vCopy>0.)st=mix(st,PAPER,grain(vCopy*.9*exp(-out1/.010)));}
  if(bd){vec3 c=family(place(scr2));st=fU>.7?mix(c,st,grain(smoothstep(.7,1.,fU))):c;}}
 if(m>0.){vec3 hs=figures();st=m<1.?mix(st,hs,m):hs;}
 if(uN>1)st=light(st);if(ECHO&&vEcho>0.)st=echo(st,uEq,vEcho,PAPER);return quietFront(thermal(st));}
// ---- TILES: clusters of places on the photograph, each with its own material and its own size of mark; the rest stays as it is
// t: tone at the character, tw: at the word's letter, or -1 where that letter would be cut by the edge; tp: here
vec3 mat(int k,float t,float tw,float tp,vec2 a,vec3 rw){
 if(k==0){vec3 g=mix(INK,DEEP,.6);return mix(mix(g,rw,.34),LITE,tw<0.?0.:words(.42)*.9);}                                          // dark glass, a few letters
 if(k==1)return mix(INK,PAPER,chr(.12+.88*t));                                                                             // light characters on ink
 if(k==2){vec2 z=vec2(90,80);vec2 b=floor(a*z);float v=textureLod(uTn,(b+.5)/z/vec2(1,asp),2.4).a;v=clamp((v-gr_.x)/gr_.y,0.,1.);return v>.52?PAPER:v>.34?mix(INK,SECOND,.75):INK;}   // big blocks
 if(k==3)return mix(LOUD,mix(INK,PAPER,step(lum(LOUD),.35)),tw<0.?0.:words(max(.42,1.-.8*tw)));                                              // words on the loud ink
 if(k==4)return toRgb(rmp(xr,tp));                                                                                          // the photograph in foreign colours
 if(k==5)return mix(mix(DEEP,INK,.35),LOUD,cov(smoothstep(.1,.95,tp)));                                                     // dots
 if(k==6)return tp<.38?INK:tp<.64?SECOND:PAPER;                                                                             // cut in three flat inks
 return mix(INK,PAPER,grain(smoothstep(.25,.7,tp)));}                                                                       // photocopy
vec3 picture(vec2 p){vec3 col=under();if(!TILES||vTil<=0.)return col;
 ivec2 r;vec2 u;if(!spot(r,u))return col;vec4 X=texelFetch(uTl,r,0),b=texelFetch(uTl,r+ivec2(0,tN.y),0);int jn=int(X.w);bvec4 J=bvec4(jn&4,jn&8,jn&16,jn&32);X.w=float(jn&3);float op=X.x>8.?0.:clamp((vTil*1.02-.84*X.x)/.16,0.,1.),w=X.w<1.?u.x:X.w<2.?1.-u.x:X.w<3.?u.y:1.-u.y;if(w>=op)return col;
 vec2 cs=(vec2(r)+.5)*vec2(tS_)*Cu+vec2(0,float(tO.y)*Cu.y+oy),ce=(texelFetch(uTl,r+ivec2(0,2*tN.y),0).xy+.5)*vec2(tS_)*Cu+vec2(0,float(tO.y)*Cu.y+oy),a=ce+(s-cs)*b.w;gr_=vec2(b.x,b.y-b.x);
#define TN(v) pow(clamp(((v)-b.x)/(b.y-b.x),0.,1.),b.z)
 vec3 rw=textureLod(tP,a/vec2(1,asp),max(log2(float(textureSize(tP,0).x)/R.x*.6),0.)).rgb;
 vec3 v=mat(int(X.y),TN(tn4(ce+(srx(pc)-cs)*b.w,2.6).a),whole(r,J)?TN(tn4(ce+(srx(wpc)-cs)*b.w,2.6).a):-1.,TN(tn4(a,.5).a),a,rw);
 vec2 eg=min(u+9.*vec2(J.xz),1.-u+9.*vec2(J.yw))*vec2(tS_)*Cu*R.x;v=mix(v,PAPER,.5*(1.-smoothstep(.6,1.4,min(eg.x,eg.y))));
 if(int(X.y)==0){float D=inD(srx(bpc));if(abs(D+.004)<.0022)v=LOUD;}      // on the glass, a stepped line along the subject
 return mix(v,col,X.z>.5?m:0.);}
void main(){
 vec2 fc=vec2(gl_FragCoord.x,R.y-gl_FragCoord.y),p=fc/R.x;
 scr=p;fU=max(0.,mixB.x);fX=max(0.,-mixB.x);if(FORM&&fo.x+fo.y>0.){pull(p,0.);sA_=tA_;sB_=tB_;}p=rd(p);scr2=p;grid(scr);look(p);A=mixF.y;
 vec3 col=picture(p);
 if(aMark>0.){float r1=h1(vec3(id,11)),w=smoothstep(.02,.004,abs(textureLod(tF,srx(pc)/vec2(1,asp),0.).r)),v=vn(id*vec2(.07,.13)+3.);col=mix(col,PAPER,glc(36.+floor(clamp(w*.5+r1*.6,0.,.999)*6.),lf,smoothstep(0.,.16,aMark*w*.40-v),R.x*Cu.x));}
 // paper and grain
 vec2 g2=fc/(R.x/2000.);float l=lum(col),n=(vn(g2*.6)+vn(g2*.6+91.)-1.)*1.2+(h1(vec3(floor(g2),3))-.5)*.3,fib=(vn(g2*vec2(.45,.02))-.5)*.4+(vn(g2*.012)-.5)*.6;
 float sat=max(col.r,max(col.g,col.b))-min(col.r,min(col.g,col.b));
 col+=(n*(.055-.040*l)+fib*.032)*(1.-.35*sat)*(col*.75+.25);
 O_=vec4(mix(textureLod(tP,scr/vec2(1,asp),0.).rgb,clamp(max(col,vec3(.055,.05,.054)),0.,1.),gB.w),1);}`;
  // The photograph itself, wherever it shows: how much more colour (dull ones gain, strong ones hardly), and how much fine grain.
  const SAT = .12, GRAIN = .028;
  const HEAT = .42;      // thermal: how much of the slow light across the subject is taken away
  // THE RIM: stations clockwise from the top. The numbers travel between neighbours, so the way between them is a morph.
  // subject: pap flat ink, let words on it, sh shade colours, cp photocopy, th thermal, pat a patchwork of materials
  // twins:   g1 the first slides out (0 under the subject, 1 in its place), body its ink, warm from the second ink to black, gty words on it, ch characters on it, tin it takes the loud ink; blk the second in big blocks; g2 the second; glow; ec the first is only an outline of characters
  // ground:  flat ink, pr flat ink that dissolves into the photograph, gr shade, over lines lie on the photograph
  // til: the chessboard
  // t: place in the lines (0 stream; -1 and 1 are their bridges to shade and silhouettes), b: from a few broad shapes to many lines, tear: torn edges. bands: this station is drawn by them.
  const stations = [
    { name: 'type',    at: 0,   v: { pap: 1, let: 1, g1: 1, body: 1, gty: 1 } },
    { name: 'figures', at: 18,  v: { g1: 1, g2: 1, body: 1, gty: 1, tin: 1, blk: 1 }, via: 1 },
    { name: 'paper',   at: 34,  v: { g1: 1, g2: 1, body: 1, glow: 1 }, via: 1 },
    { name: 'inks',    at: 54,  v: { flat: 1, g1: 1, g2: 1, body: 1, warm: 1 }, bands: 1, t: 1, b: -.7, over: 1 },
    { name: 'patches', at: 75,  v: { flat: 1, g1: 1, body: 1, warm: 1, pat: 1 }, bands: 1, t: 1, b: -.7, over: 1, via: 1 },
    { name: 'shapes',  at: 102, v: { g1: 1, body: 1, warm: 1, pap: 1, let: 1 }, bands: 1, t: 0, b: -.7, over: 1, via: 1 },
    { name: 'torn',    at: 131, v: { warm: 1 }, bands: 1, t: 0, b: -.4, tear: 1, via: 1 },
    { name: 'stream',  at: 157, v: { warm: 1 }, bands: 1, t: 0, b: .6, tear: .1 },
    { name: 'shade',   at: 186, v: { sh: 1, gr: 1, warm: 1 }, bands: 1, t: -1, b: .8, tear: .4, via: 1 },
    { name: 'print',   at: 216, v: { cp: 1, pr: 1, g1: 1, body: 1, warm: 1, ch: 1 } },
    { name: 'thermal', at: 250, v: { th: 1, warm: 1 } },
    { name: 'tiles',   at: 284, v: { til: 1 } },
    { name: 'echo',    at: 320, v: { ec: 1, g1: 1 }, via: 1 },
  ];
  // THE CAST. With two figures or more every station has four parts, and the figures take neighbouring ones (turn moves them round), so between neighbours there is always a photograph.
  // sil a clean flat ink, fw words on it, glow its light; pap ink from the lights down, let words on it; code light characters on black; gold words in the second ink on the photo; acc the photo with one ink in its shadows; dress its darks in blocks of ink, its lights untouched; hs heat in the second ink
  // ink: L loud, S second, P paper, K ink
  const CAST = {
    type:    [{ pap: 1, let: 1, ink: 'L' }, { gold: 1 }, { pap: 1, let: 1, ink: 'P' }, {}],
    figures: [{ acc: 1, ink: 'S' }, { sil: 1, fw: 1, ink: 'P' }, { acc: 1, ink: 'L' }, { sil: 1, fw: 1, ink: 'K' }],
    paper:   [{ sil: 1, glow: 1, ink: 'P' }, {}, { sil: 1, glow: 1, ink: 'P' }, {}],
    inks:    [{ sil: 1, ink: 'K' }, {}, { sil: 1, ink: 'P' }, {}],
    patches: [{ pat: 1 }, {}, { sil: 1, ink: 'K' }, {}],
    shapes:  [{ pap: 1, let: 1, ink: 'P' }, {}, { pap: 1, let: 1, ink: 'L' }, {}],
    torn:    [{ dress: 1, ink: 'S' }, {}, { pap: 1, let: 1, ink: 'P' }, {}],
    stream:  [{ sil: 1, fw: 1, ink: 'K' }, {}, { pap: 1, ink: 'P' }, {}],
    shade:   [{ sh: 1 }, {}, { pap: 1, ink: 'P' }, { sh: 1 }],
    print:   [{ cp: 1 }, { code: 1 }, {}, { code: 1 }],
    thermal: [{ th: 1 }, {}, { th: 1, hs: 1 }, {}],
    tiles:   [{}, { acc: 1, ink: 'S' }, {}, { acc: 1, ink: 'L' }],
    echo:    [{}, {}, {}, {}],
  }, PART = ['pap', 'let', 'sh', 'cp', 'pat', 'th', 'code', 'fw', 'sil', 'gold', 'hs', 'glow', 'acc', 'dress'];
  // Equal turns of a knob should be equal amounts of change. These tables hold how the change is spread, measured on six photos: per arc between two stations (or two form poles), and per station along the radius.
  const EVEN = {"style":[[0.0,0.0632,0.1318,0.1933,0.2335,0.2608,0.2812,0.3,0.3168,0.3329,0.3491,0.3648,0.3813,0.398,0.4154,0.4333,0.4516,0.4703,0.4895,0.5089,0.5289,0.55,0.5697,0.5914,0.6119,0.6342,0.6566,0.6779,0.7009,0.7215,0.7449,0.7663,0.7878,0.8092,0.8315,0.8553,0.8799,0.9072,0.9334,0.9651,1.0],[0.0,0.103,0.133,0.1597,0.1866,0.2112,0.2351,0.2587,0.2826,0.3048,0.3257,0.3468,0.367,0.3859,0.4052,0.4235,0.4423,0.4605,0.4805,0.5017,0.521,0.5404,0.5601,0.5816,0.6017,0.6214,0.6392,0.6553,0.672,0.6909,0.7127,0.7341,0.7554,0.7797,0.8076,0.8377,0.8661,0.8932,0.9225,0.9553,1.0],[0.0,0.0844,0.1513,0.1796,0.2112,0.2347,0.2545,0.2722,0.2879,0.3021,0.315,0.3269,0.3382,0.3493,0.3601,0.3704,0.3803,0.3901,0.4,0.4101,0.4202,0.4302,0.4404,0.4506,0.4611,0.4721,0.4836,0.4957,0.5084,0.5217,0.5357,0.5505,0.5667,0.5842,0.6038,0.6264,0.6529,0.6864,0.7265,0.8099,1.0],[0.0,0.0446,0.0829,0.1149,0.1427,0.1679,0.1907,0.2135,0.2344,0.2556,0.2751,0.2953,0.3146,0.3365,0.3586,0.3836,0.4056,0.4304,0.454,0.477,0.4987,0.5193,0.54,0.561,0.5804,0.6014,0.6212,0.6412,0.6594,0.6764,0.6948,0.7133,0.734,0.7545,0.7767,0.8004,0.8279,0.8596,0.8987,0.9454,1.0],[0.0,0.1059,0.1717,0.2091,0.2474,0.2783,0.3071,0.3308,0.3521,0.3713,0.3891,0.4054,0.4208,0.435,0.449,0.4619,0.4749,0.4872,0.4998,0.5117,0.5239,0.5363,0.5487,0.561,0.5732,0.5855,0.5979,0.6105,0.6233,0.636,0.6493,0.6634,0.6775,0.6924,0.7083,0.7255,0.7454,0.7706,0.8028,0.8747,1.0],[0.0,0.0666,0.1317,0.1946,0.2389,0.2731,0.2983,0.3199,0.3387,0.356,0.3721,0.3861,0.4008,0.4134,0.4268,0.4392,0.4519,0.4646,0.477,0.4897,0.5027,0.5167,0.5312,0.5462,0.5618,0.5774,0.5941,0.6117,0.6302,0.6503,0.6711,0.6944,0.7196,0.7476,0.7764,0.8067,0.8384,0.8715,0.9058,0.9475,1.0],[0.0,0.0243,0.0481,0.0707,0.0932,0.1157,0.138,0.1602,0.1818,0.2036,0.2256,0.2481,0.2709,0.2934,0.3152,0.336,0.356,0.376,0.3955,0.4146,0.4334,0.4523,0.4715,0.491,0.5108,0.5312,0.5521,0.5735,0.5957,0.619,0.6429,0.6676,0.6935,0.7216,0.7531,0.7876,0.8252,0.8654,0.9079,0.9523,1.0],[0.0,0.0759,0.1274,0.1709,0.2007,0.2249,0.245,0.263,0.2799,0.2964,0.3124,0.3278,0.3423,0.3557,0.3684,0.3806,0.3925,0.4043,0.416,0.4274,0.4385,0.4491,0.4594,0.47,0.481,0.4927,0.5048,0.5172,0.53,0.5434,0.5578,0.5734,0.59,0.6079,0.6267,0.6481,0.6719,0.7028,0.7384,0.8101,1.0],[0.0,0.0365,0.0722,0.1038,0.1266,0.1443,0.1589,0.1744,0.1931,0.2191,0.2486,0.2864,0.3235,0.3665,0.4002,0.4305,0.4527,0.4726,0.4901,0.5068,0.5222,0.5372,0.5529,0.5693,0.5864,0.6041,0.6234,0.6465,0.6709,0.6957,0.7175,0.7382,0.7593,0.782,0.8048,0.8294,0.8563,0.8883,0.9246,0.9619,1.0],[0.0,0.0312,0.0621,0.0908,0.1182,0.1446,0.1688,0.192,0.2141,0.238,0.2593,0.2815,0.3033,0.3275,0.3516,0.3767,0.4014,0.4293,0.4555,0.4835,0.5112,0.54,0.5716,0.6078,0.6419,0.675,0.7069,0.7367,0.7648,0.7865,0.8074,0.8213,0.8325,0.8415,0.8499,0.8584,0.8674,0.8786,0.8914,0.9174,1.0],[0.0,0.0705,0.1161,0.1446,0.1646,0.1881,0.208,0.2295,0.2484,0.2672,0.2835,0.3016,0.3179,0.3341,0.3498,0.3654,0.3835,0.4002,0.4187,0.4353,0.4539,0.4726,0.4913,0.5093,0.5276,0.5478,0.5677,0.5879,0.6085,0.6293,0.6498,0.6696,0.6894,0.7074,0.7253,0.7428,0.7636,0.7871,0.8115,0.8703,1.0],[0.0,0.245,0.3205,0.3886,0.4277,0.4549,0.4718,0.4925,0.5118,0.5303,0.5485,0.5664,0.5836,0.6009,0.6177,0.6344,0.6504,0.6666,0.6821,0.6979,0.7129,0.7281,0.7431,0.7587,0.7733,0.7878,0.8021,0.8165,0.8307,0.8441,0.858,0.8717,0.8858,0.8996,0.913,0.9273,0.9414,0.9557,0.9704,0.9848,1.0],[0.0,0.0899,0.1429,0.182,0.2131,0.2435,0.273,0.3037,0.3341,0.3618,0.3899,0.4155,0.4415,0.4643,0.4872,0.5068,0.5256,0.5434,0.5596,0.5741,0.5869,0.5997,0.6116,0.6229,0.6342,0.6447,0.6555,0.6652,0.6756,0.6864,0.6968,0.7084,0.7201,0.7333,0.7496,0.7668,0.7893,0.8179,0.856,0.9149,1.0]],"styleR":[[0.0,0.1185,0.1833,0.231,0.2767,0.3227,0.3695,0.4073,0.4371,0.4597,0.4809,0.5014,0.5204,0.5389,0.5565,0.5732,0.589,0.6046,0.6188,0.6328,0.646,0.6594,0.6721,0.685,0.6978,0.7118,0.7252,0.7406,0.7566,0.7746,0.7943,0.816,0.8384,0.8601,0.882,0.9028,0.9234,0.9427,0.9625,0.9817,1.0],[0.0,0.1818,0.3471,0.426,0.4644,0.4876,0.5144,0.539,0.5625,0.5852,0.6063,0.6266,0.6448,0.6624,0.6796,0.6967,0.7128,0.7284,0.7435,0.7582,0.7722,0.7855,0.7987,0.8119,0.8245,0.8369,0.8489,0.8607,0.8723,0.8836,0.8943,0.9051,0.9157,0.9267,0.9373,0.9481,0.9591,0.9698,0.9802,0.9902,1.0],[0.0,0.0991,0.1909,0.2727,0.3697,0.413,0.438,0.4543,0.4715,0.49,0.5084,0.5266,0.5447,0.5627,0.5804,0.598,0.6153,0.6325,0.6497,0.6671,0.6844,0.7016,0.7185,0.7356,0.7523,0.7689,0.7855,0.8016,0.8176,0.8333,0.849,0.8646,0.8797,0.8946,0.9094,0.9244,0.9396,0.955,0.9701,0.9853,1.0],[0.0,0.1481,0.2091,0.2368,0.2627,0.2848,0.3036,0.3211,0.3367,0.3518,0.3659,0.3794,0.3924,0.4061,0.4183,0.4297,0.4396,0.4503,0.4612,0.4724,0.4841,0.4962,0.5088,0.5218,0.5355,0.5495,0.5647,0.5805,0.5975,0.6158,0.6351,0.6565,0.68,0.707,0.7364,0.7708,0.8095,0.8528,0.8981,0.9474,1.0],[0.0,0.1526,0.2041,0.2263,0.2502,0.2692,0.2871,0.3032,0.3178,0.3318,0.3449,0.3579,0.3703,0.3822,0.3939,0.4063,0.4175,0.4286,0.4384,0.449,0.4597,0.4707,0.4823,0.4941,0.5065,0.5192,0.5324,0.5466,0.5613,0.5773,0.5941,0.6126,0.6326,0.6545,0.6786,0.7068,0.7384,0.7774,0.8263,0.8985,1.0],[0.0,0.0925,0.1305,0.1519,0.1709,0.1872,0.2015,0.2142,0.2265,0.2382,0.2503,0.2619,0.2737,0.2855,0.2968,0.309,0.3208,0.3338,0.3472,0.3614,0.3768,0.3933,0.411,0.4304,0.4501,0.4727,0.4949,0.517,0.539,0.5598,0.5815,0.6018,0.6224,0.6428,0.6625,0.6833,0.7046,0.7317,0.7763,0.8713,1.0],[0.0,0.0981,0.1295,0.1442,0.1589,0.1711,0.1819,0.1918,0.202,0.2109,0.2203,0.2291,0.2382,0.2473,0.2564,0.2659,0.2752,0.2845,0.2936,0.3035,0.3129,0.3229,0.3329,0.3439,0.355,0.3668,0.3791,0.3919,0.4058,0.4197,0.4348,0.4503,0.4675,0.4856,0.5052,0.5253,0.5465,0.5703,0.5889,0.6486,1.0],[0.0,0.0979,0.129,0.1438,0.1585,0.1706,0.1815,0.1914,0.2016,0.2108,0.2201,0.2292,0.2384,0.2475,0.2568,0.2662,0.2755,0.2848,0.294,0.3036,0.3134,0.323,0.3332,0.344,0.3552,0.3669,0.3792,0.3919,0.4055,0.4195,0.4343,0.4496,0.4664,0.4845,0.5037,0.5237,0.5448,0.5686,0.5876,0.6465,1.0],[0.0,0.1396,0.1748,0.1918,0.209,0.2246,0.2393,0.2529,0.2663,0.279,0.2928,0.3076,0.3242,0.342,0.3582,0.373,0.386,0.3985,0.4096,0.4209,0.4313,0.4421,0.4522,0.4632,0.4737,0.4854,0.4972,0.5104,0.5248,0.541,0.5604,0.5827,0.6103,0.6424,0.6826,0.7425,0.8169,0.8828,0.9288,0.9659,1.0],[0.0,0.0693,0.0977,0.1152,0.1275,0.1362,0.1455,0.153,0.1616,0.1707,0.1829,0.1985,0.219,0.2424,0.272,0.3041,0.341,0.376,0.4133,0.4448,0.4763,0.5013,0.5295,0.5552,0.582,0.6087,0.6336,0.6582,0.6843,0.7069,0.733,0.7564,0.7836,0.8067,0.8311,0.8562,0.8837,0.9113,0.9398,0.9696,1.0],[0.0,0.1091,0.161,0.1831,0.2062,0.2266,0.2456,0.2628,0.2794,0.2952,0.3122,0.3279,0.3445,0.362,0.3835,0.4043,0.4253,0.4445,0.4649,0.4844,0.5031,0.5224,0.5426,0.5628,0.5824,0.6014,0.6194,0.6359,0.6518,0.6652,0.6813,0.697,0.7141,0.7288,0.7459,0.7647,0.788,0.8142,0.8402,0.8925,1.0],[0.0,0.0595,0.1,0.125,0.1433,0.1615,0.1782,0.1946,0.2119,0.229,0.247,0.2639,0.2806,0.2968,0.3128,0.3285,0.3438,0.3594,0.3754,0.3915,0.4083,0.4248,0.4424,0.4594,0.4764,0.4937,0.5118,0.5301,0.5489,0.568,0.5893,0.6109,0.6329,0.6546,0.6759,0.6979,0.7197,0.7423,0.7668,0.8067,1.0],[0.0,0.3578,0.436,0.4606,0.4746,0.4945,0.5109,0.5282,0.5445,0.5606,0.5761,0.5918,0.6073,0.6226,0.6378,0.6524,0.6675,0.682,0.697,0.7112,0.7255,0.74,0.7542,0.7687,0.782,0.7964,0.8098,0.8243,0.8376,0.8511,0.8648,0.8784,0.8919,0.9053,0.9184,0.9324,0.9455,0.9595,0.9728,0.9869,1.0]],"form":[[0,0.104,0.1629,0.2053,0.2412,0.2763,0.3115,0.3492,0.3883,0.429,0.4722,0.5166,0.5616,0.6067,0.6519,0.6972,0.742,0.7873,0.8367,0.8958,1],[0,0.0778,0.1292,0.1757,0.22,0.2632,0.3056,0.3489,0.3941,0.4412,0.4902,0.5418,0.5935,0.6444,0.6961,0.7474,0.7986,0.8493,0.8983,0.9492,1],[0,0.1298,0.191,0.2266,0.2539,0.2743,0.2912,0.3081,0.3253,0.3428,0.3602,0.3816,0.4066,0.4399,0.4912,0.5705,0.6285,0.6881,0.7839,0.8828,1],[0,0.1027,0.1598,0.2018,0.2417,0.2781,0.311,0.3396,0.3674,0.396,0.4249,0.456,0.4904,0.5296,0.5723,0.6205,0.6724,0.7278,0.7877,0.8641,1]]}, RIM = stations.map(s => s.at);
  const tab = (T, t) => { t = clamp(t) * (T.length - 1); const i = Math.min(T.length - 2, t | 0); return mix(T[i], T[i + 1], t - i); };
  const arc = (P, a) => { let i = P.length - 1; for (let k = 0; k < P.length; k++) if (a >= P[k]) i = k; const w = ((P[(i + 1) % P.length] - P[i] + 360) % 360) || 360; return { i, j: (i + 1) % P.length, w, t: (a - P[i]) / w }; };
  const even = (T, P, a) => { const q = arc(P, a); return P[q.i] + tab(T[q.i], q.t) * q.w; };
  const reach = (T, P, a, r) => { if (r > .85) return r; const q = arc(P, a); return .85 * mix(tab(T[q.i], r / .85), tab(T[q.j], r / .85), q.t); };
  // THE SECOND KNOB: up flames, right tone ink, down contour, left drips. Each gets as much as the dot points to it; near the centre nothing happens
  function form(fx, fy, k) { const r = Math.hypot(fx, fy), a = clamp((Math.min(1, r / .85) * k - .05) / .95); return [-fy, fx, fy, -fx].map((v, i) => tab(EVEN.form[i], a * Math.max(0, v) / (r || 1))); } // -> 0..1
  const KITCH = [...new Set(".'-:;+=/*<icvxzLTJYFCSUZ2375XVKAEPOHNDGRQBMW#@8&4")].join('');
  const ASKS = 'GestureEvent' in root; // Safari: there every question to the card waits for all that it still has to do
  const nap = ms => new Promise(done => setTimeout(done, ms));
  // lets the page breathe: a new task, without the 4 ms that timers take when they are nested
  const rest = (() => { const waiting = [], { port1, port2 } = new MessageChannel(); port1.onmessage = () => waiting.shift()(); return () => new Promise(done => { waiting.push(done); port2.postMessage(0); }); })();

  // ---- READING A PHOTO, away from the page. begin(photo), then finish(mask, figures) -> { maps, facts }. stop(): nobody wants it any more
  let onPage = null; // the reader as a plain script, where a worker cannot do it
  const readerHere = () => onPage ||= root.shhhardRead ? Promise.resolve(root.shhhardRead) : new Promise((done, fail) => { const s = Object.assign(document.createElement('script'), { src: READER, onload: () => done(root.shhhardRead), onerror: fail }); document.head.append(s); });
  let away = typeof Worker !== 'undefined';
  // a picture as bytes, 1000 wide and 512 wide
  async function shrink(im, w, h) {
    const take = (from, w, h, quality) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = quality; x.drawImage(from, 0, 0, w, h); return [c, x.getImageData(0, 0, w, h).data]; };
    const W = 512, H = Math.max(8, Math.round(W * h / w)), [c, big] = take(im, w, h, 'high'); await rest(); const [d, small] = take(c, W, H, 'low'); c.width = d.width = 0; return { w, h, big, W, H, small };
  }
  const bytesOf = p => p ? [p.big.buffer, p.small.buffer] : [];
  // two workers for one photo: one reads nearly everything, the other the bands. They rehearse as soon as they are hired, and leave with all their memory when the photo is read
  function hire() {
    const [all, current] = ['all', 'current'].map(part => { const worker = new Worker(READER); let broken = null, fail = () => {}; if (part == 'current') worker.postMessage({ rehearse: part });
      worker.onerror = e => { e.preventDefault?.(); fail(broken = new Error('no worker')); }; // it can break before anybody has asked it for anything
      return { tell: (what, move) => worker.postMessage(what, move), ask: (what, move) => new Promise((done, no) => { if (broken) throw broken; fail = no; worker.onmessage = ({ data }) => data.error ? no(data.error) : done(data); worker.postMessage(what, move); }), end: () => worker.terminate() }; });
    return { all, current, end() { all.end(); current.end(); } };
  }
  function reading(photo, crew, alone) {
    const iw = photo.naturalWidth || photo.width, ih = photo.naturalHeight || photo.height, asp = ih / iw, w = 1000, h = Math.round(w * asp), both = (a, b) => ({ maps: { ...a.maps, ...b.maps }, facts: { ...a.facts, ...b.facts } });
    let small; const picture = async () => ({ ...await alone(() => shrink(photo, w, h)), asp }), sent = crew && picture().then(p => { small = { W: p.W, H: p.H, small: p.small.slice() }; crew.all.tell({ photo: p }, bytesOf(p)); }); sent?.catch(() => {});
    return {
      async finish(mask, figures) {
        await sent; const m = mask && await alone(() => shrink(mask, w, h));
        if (crew) try { return both(...await Promise.all([crew.current.ask({ current: [small, m && { small: m.small.slice() }] }), crew.all.ask({ mask: m, figures })])); } catch { away = false; } finally { crew.end(); }
        const reader = await readerHere(), p = await picture(); await rest(); const first = reader.readPhoto(p); await rest(); const most = reader.readSubject(first, m, figures); await rest(); return both(most, reader.readCurrent(p, m));
      },
      stop() { crew?.end(); },
    };
  }

  // ---- WHAT A SHADER CAN HAVE: threads (flames and drips), lines, thermal colours, echo, chessboard, patchwork, twins, ink and contour; and what the figures are made of
  const PARTS = ['FORM', 'BANDS', 'WARM', 'ECHO', 'TILES', 'PATCH', 'TWINS', 'QUIET', 'PAP', 'SHADES', 'COPY', 'GOLD', 'ACCENT', 'CODE', 'SIL'], [FORM, BANDS, WARM, ECHO, TILES, PATCH, TWINS, QUIET] = PARTS.map((_, i) => 1 << i), ALL = (1 << PARTS.length) - 1, WEIGHT = [6, 5, 3, 2, 2, 2, 4, 2, 1, 1, 1, 1, 1, 1, 1];
  const BODY = Object.entries({ th: 'WARM', pat: 'PATCH', pap: 'PAP', sh: 'SHADES', cp: 'COPY', gold: 'GOLD', acc: 'ACCENT', dress: 'ACCENT', code: 'CODE', sil: 'SIL' }).map(([k, name]) => [k, 1 << PARTS.indexOf(name)]), bodyFlags = has => BODY.reduce((f, [k, bit]) => has(k) ? f | bit : f, 0); // what a figure can be made of
  const weigh = flags => WEIGHT.reduce((a, v, i) => a + (flags >> i & 1) * v, 0);
  // everything that can come up between two stations, whatever the other knobs say
  function rimFlags(a, b, several) { const any = k => a.v[k] || b.v[k] || several && [...CAST[a.name], ...CAST[b.name]].some(p => p[k]), bands = a.bands && b.bands; return bodyFlags(any) | (bands ? BANDS : 0) | (a.v.ec || b.v.ec ? ECHO : 0) | (a.v.til || b.v.til ? TILES : 0) | (!several && any('g1') || bands && (a.t > 0 || b.t > 0) ? TWINS : 0); }

  /** first: the look the page will open with ({ sx, sy }), to have its shader before the first photo. Optional. */
  function create(cv, { first } = {}) {
    const gl = cv.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true }), list = stations, n = list.length;
    gl.getExtension('EXT_color_buffer_float'); gl.getExtension('OES_texture_float_linear'); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    let gone = false; cv.addEventListener('webglcontextlost', () => { gone = true; job?.stop(); crew?.end(); }, { once: true }); // whoever made this engine makes another

    // ---- SHADERS. One text; what a look may need is told apart by FLAGS, constants, so that whatever is not used falls away: a shader pays for everything written in it, used or not
    // Light ones hold what one part of the rim needs, wide ones can draw anything. They are made one at a time, while nothing moves, and the lightest finished one draws: the picture is the same
    // The card cannot draw while it finishes one, and that takes a phone a good while. So the wide ones are made once, and light ones only where the wide ones are too slow
    // Nothing is asked of the card before it has finished: asking is what would stop the page
    const programs = new Map(), parallel = gl.getExtension('KHR_parallel_shader_compile'), told = {}; let U = {}, now = null;
    // the two stations around an angle, and how far between them
    function rim(ang) { let i = n - 1; for (let k = 0; k < n; k++) if (ang >= list[k].at) i = k; if (ang < list[0].at) i = n - 1; const a = list[i], b = list[(i + 1) % n], w = ((b.at - a.at + 359.999) % 360) + .001; return { a, b, t: ((ang - a.at + 360) % 360) / w }; }
    const deg = (x, y) => (Math.atan2(x, -y) * 180 / Math.PI + 360) % 360, rimOf = ({ sx = 0, sy = 0, fx = 0, fy = 0 }, several) => { const q = rim(even(EVEN.style, RIM, deg(sx, sy))), [up, right, down, left] = form(fx, fy, 1); return rimFlags(q.a, q.b, several) | (up || left ? FORM : 0) | (right || down ? QUIET : 0); };
    const NAMES = ['tP', 'uTn', 'uTl', 'tA', 'tF', 'uNo', 'kF', 'kS', 'uFg'];
    const settled = async done => { for (let ms = 4; !gone && !done(); ms = Math.min(ms + 2, 16)) await nap(ms); };
    // finishing a shader and reading pixels back wait for each other: both want the card, and the page would stand still meanwhile
    let held = Promise.resolve(); const alone = async f => { const before = held; let free; held = new Promise(done => free = done); await before; try { return await f(); } finally { free(); } };
    // one after another; those somebody waits for go first
    const queue = []; let busy = false;
    const program = (several, flags, soon = false) => { const key = several * (ALL + 1) + flags; let p = programs.get(key);
      if (!p) { programs.set(key, p = { several, flags, weight: weigh(flags) }); p.made = new Promise(done => p.done = done); queue.push(p); if (!busy) { busy = true; Promise.resolve().then(work); } }
      if (soon && queue.includes(p)) { queue.splice(queue.indexOf(p), 1); queue.unshift(p); } return p.made; };
    async function work() { for (let p; !gone && (p = queue.shift());) { try { await make(p); } catch (e) { console.log(e); } p.done(); } for (const p of queue) p.done(); busy = false; }
    async function make(p) { const { several, flags } = p, start = performance.now();
      const pr = gl.createProgram(), parts = [[gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.,0,1);}'], [gl.FRAGMENT_SHADER, SHADER.replace('FLAGS', `const int uN=${several + 1};const bool ` + PARTS.map((name, i) => `${name}=${!!(flags >> i & 1)}`) + ';')]].map(([type, text]) => { const o = gl.createShader(type); gl.shaderSource(o, text); gl.compileShader(o); gl.attachShader(pr, o); return o; });
      gl.linkProgram(pr); gl.flush(); if (parallel) await settled(() => gl.getProgramParameter(pr, parallel.COMPLETION_STATUS_KHR)); else await rest(); if (gone) return;
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { console.log('GLSL ' + parts.map(o => gl.getShaderInfoLog(o)).join('') + gl.getProgramInfoLog(pr)); return; } for (const o of parts) gl.deleteShader(o);
      const u = {}; for (let i = 0, k = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i < k; i++) { const a = gl.getActiveUniform(pr, i).name; u[a.replace('[0]', '')] = gl.getUniformLocation(pr, a); }
      const linked = performance.now() - start, is = { pr, u };
      // the card finishes a shader at its first drawing, so there is one now, outside the canvas
      await alone(async () => { if (gone) return; const before = now; use(is); NAMES.forEach((k, i) => u[k] && gl.uniform1i(u[k], i)); gl.viewport(-9, -9, 1, 1); gl.drawArrays(gl.TRIANGLES, 0, 3); if (before) use(before); gl.flush();
        if (ASKS) await nap(clamp(linked * (flags & FORM && flags & BANDS ? 3.2 : 1.6), 80, 3000)); if (gone) return;
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); await settled(() => gl.getSyncParameter(fence, gl.SYNC_STATUS) != gl.UNSIGNALED); gl.deleteSync(fence); });
      if (gone) return; p.is = is; if (missed) draw(missed);
    }
    // whatever is set stays in `told` and is told again to the shader that takes over
    function use(is) { if (now == is) return; now = is; gl.useProgram(is.pr); U = is.u; for (const k in told) if (U[k]) gl[told[k][0]](U[k], told[k][1]); }
    /** The light shader of a look that is about to come, so that it is there from the first frame. Without a look, the one that draws all. Makes nothing where it would hold the page */
    async function warm(look, several = F?.nf > 1 ? 1 : 0) { if (parallel && !gone) await program(several, look ? rimOf(look, several) : ALL, true); }
    let missed = null, last = first; // a look that came before its shader: it is drawn when that is finished. And the last one asked for: the next photo waits for its shader, or, when no look is known, for the one that draws all
    // the lightest finished shader that has all these flags
    function lightest(several, flags) { let best = null; for (const p of programs.values()) if (p.is && p.several == several && !(flags & ~p.flags) && (!best || p.weight < best.weight)) best = p; return best?.is; }
    // nothing has moved for a while
    const STILL = 700; let moved = -STILL; const still = async () => { for (let ms; !gone && (job || (ms = moved + STILL - performance.now()) > 0);) await nap(job ? 200 : ms); };
    // when it rests: the shader for this part of the rim, then those the next touch may ask for
    let resting = 0;
    function prepare(several, arc, flags) { clearTimeout(resting); if (!parallel) return; const at = n => rimFlags(list[(arc + n + list.length) % list.length], list[(arc + n + 1) % list.length], several), here = at(0);
      const mine = resting = setTimeout(async () => { for (const f of [here | flags, here, here | FORM, here | QUIET, at(1), at(-1)]) { if (mine != resting || gone || job) return; if (programs.size < 40 || f == (here | flags)) { const news = !programs.has(several * (ALL + 1) + f); await program(several, f); if (news) await still(); } } }, STILL); }
    const arr = (k, n, v, t = 'fv') => { const f = 'uniform' + n + t; told[k] = [f, v]; if (U[k]) gl[f](U[k], v); }, set = (k, ...v) => arr(k, v.length, v), seti = (k, ...v) => arr(k, v.length, v, 'iv');

    // ---- TEXTURES. mode: 0 as they are, 1 smooth, 2 smooth at every size
    const tex = (k, mode, put, texture = gl.createTexture()) => { gl.activeTexture(gl.TEXTURE0 + NAMES.indexOf(k)); gl.bindTexture(gl.TEXTURE_2D, texture); put(); if (mode == 2) gl.generateMipmap(gl.TEXTURE_2D); const f = mode ? gl.LINEAR : gl.NEAREST, e = k == 'uNo' ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      for (const [p, v] of [[gl.TEXTURE_MAG_FILTER, f], [gl.TEXTURE_MIN_FILTER, mode == 2 ? gl.LINEAR_MIPMAP_LINEAR : f], [gl.TEXTURE_WRAP_S, e], [gl.TEXTURE_WRAP_T, e]]) gl.texParameteri(gl.TEXTURE_2D, p, v); return texture; };
    const image = (as, format, type) => ([w, h, d]) => () => gl.texImage2D(gl.TEXTURE_2D, 0, as, w, h, 0, format, type, d), byte = image(gl.R8, gl.RED, gl.UNSIGNED_BYTE);
    const MAPS = { tones: ['uTn', 2, image(gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE)], places: ['uTl', 0, image(gl.RGBA32F, gl.RGBA, gl.FLOAT)], contour: ['tF', 1, image(gl.R16F, gl.RED, gl.FLOAT)], quiet: ['kF', 1, image(gl.RG16F, gl.RG, gl.HALF_FLOAT)], flow: ['kS', 1, image(gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT)], each: ['uFg', 1, image(gl.RGBA16F, gl.RGBA, gl.FLOAT)] };
    let shown = {}; // the textures of the photo on the canvas

    // ---- WHAT NEVER CHANGES: noise and letters
    { const o = new Uint8Array(65536); let s = 12345; for (let i = 0; i < 65536; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; o[i] = s >>> 24; } tex('uNo', 1, byte([256, 256, o])); }
    let crew = away ? hire() : null;
    const letters = (async () => {
      await rest(); const pen = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.font = 'bold 100px Menlo,ui-monospace,Consolas,monospace'; x.textAlign = 'center'; return x; };
      const x = pen(64, 116), weight = {}; for (const g of KITCH) { x.fillStyle = '#000'; x.fillRect(0, 0, 64, 116); x.fillStyle = '#fff'; x.fillText(g, 32, 93, 62); const d = x.getImageData(0, 0, 64, 116).data; let k = 0; for (let i = 0; i < d.length; i += 4) k += d[i]; weight[g] = k; } await rest();
      const S = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ1732546980.-+=*#' + [...KITCH].sort((a, b) => weight[a] - weight[b]).join('').padEnd(47, '@').slice(0, 47), w = S.length * 64, h = 116, y = pen(w, h); y.fillRect(0, 0, w, h); y.fillStyle = '#fff'; [...S].forEach((g, i) => y.fillText(g, i * 64 + 32, 93, 62)); const d = y.getImageData(0, 0, w, h).data; await rest(); if (gone) return;
      let o; if (crew) try { o = (await crew.all.ask({ letters: [d, w, h] }, [d.buffer])).letters; crew?.all.tell({ rehearse: 'all' }); } catch { away = false; crew?.end(); crew = null; } o ||= (await readerHere()).lettersOf(d.length ? d : y.getImageData(0, 0, w, h).data, w, h); if (!gone) tex('tA', 1, byte([w, h, o]));
    })();
    const ready = Promise.all([parallel && last ? warm(last, 0) : program(0, ALL, true), letters]).then(() => !gone && [...programs.values()].some(p => p.is));
    // the rest of the set, once: first what the photo on the canvas can ask for
    ready.then(async ok => { if (!ok || !parallel) return; const left = [[0, ALL & ~FORM], [1], [1, ALL & ~FORM], [0, ALL], [1, ALL]];
      while (left.length) { await still(); if (gone) return; const mine = F ? +(F.nf > 1) : left[0][0], at = Math.max(0, left.findIndex(k => k[0] == mine)), [[several, flags]] = left.splice(at, 1); await (flags ? program(several, flags) : warm(last || {}, several)); await rest(); } }).catch(() => {});

    // ---- A PHOTO ARRIVES. The one before stays on the canvas until everything about the new one is in place
    let F = null, job = null;
    function expect(photo) {
      if (job?.photo === photo) return job; job?.stop(); let over;
      const mine = {}, it = job = { photo, mine, live: () => job === it && !gone, over: new Promise(done => over = done), stop() { if (job === it) job = null; over(false); read?.stop(); if (!gone) for (const k in mine) gl.deleteTexture(mine[k]); } };
      let read; it.read = letters.then(() => { if (!it.live()) return; const c = away ? crew || hire() : null; crew = null; return read = reading(photo, c, alone); });
      // whole: the card takes it in one go. In strips it was slower and held the page for longer
      it.sent = rest().then(() => { if (!it.live()) return; mine.tP = tex('tP', 2, () => gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo)); show('tP'); }); it.sent.catch(() => {});
      return it;
    }
    const show = k => { gl.activeTexture(gl.TEXTURE0 + NAMES.indexOf(k)); gl.bindTexture(gl.TEXTURE_2D, shown[k] || null); };
    /** true when draw() shows this photo; false when another one came in the meantime, or the canvas lost its memory */
    function setPhoto(photo, mask, figures = null) { if (job?.asked) job.stop(); const it = expect(photo); it.asked = true; return Promise.race([it.over, place(it, mask, figures)]); }
    async function place(it, mask, figures) { const { mine } = it;
      const read = await it.read; if (!it.live()) return false; const { maps, facts: f } = await read.finish(mask, figures); if (!it.live()) return false;
      for (const k in maps) { const [name, mode, put] = MAPS[k]; mine[name] = tex(name, mode, put(maps[k])); show(name); await rest(); if (!it.live()) return false; }
      await it.sent; await ready; const several = f.nf > 1 ? 1 : 0; if (!parallel || !last) await program(several, ALL, true); else if (!lightest(several, rimOf(last, several))) await warm(last, several); if (!it.live()) return false; if (![...programs.values()].some(p => p.is && p.several == several)) throw new Error('no shader');
      const old = shown; shown = mine; job = null; for (const k in mine) show(k); for (const k in old) gl.deleteTexture(old[k]);
      set('kN', ...f.kN); set('kP', ...f.kP); set('uBig', ss(.2, .32, f.area)); set('Cu', CU, CV); set('oy', f.oy); set('asp', f.asp); set('seed', f.seed); set('gT', ...f.lohi); set('uH', ...f.hp); set('uHr', f.hr); set('CEN', f.cx, f.cy); set('HAS', f.has ? 1 : 0); set('dMax', Math.max(.12, -f.deepest)); seti('tO', 0, f.ty); seti('tN', ...f.tiles); seti('tS_', TC, TR); arr('uHeat', 4, f.heat);
      set('uSat', SAT); set('uSlow', HEAT); set('uGrain', GRAIN); set('uTg', .105 * clamp(f.wide / .34, .34, 1)); set('GR', ...f.gr, 0);
      F = f; setTimeout(() => { if (away && !gone && !job) crew ||= hire(); }, 2500); return true; // ready for the next one
    }
    // how far the print's ink has got: s 0..1, the same share of any photo's ground
    const printAt = ({ levels, most }, s) => s <= 0 ? 9 : levels[clamp(Math.round(s * most * (levels.length - 1)), 0, levels.length - 1)] + .45 * ss(.2, 0, s);

    const mixOf = (c, a, b) => { let n = 0, d = 0; for (let i = 0; i < 3; i++) { n += (c[i] - a[i]) * (b[i] - a[i]); d += (b[i] - a[i]) ** 2; } return clamp(n / (d || 1)); };
    const KEYS = ['pap', 'let', 'flat', 'g1', 'g2', 'gty', 'body', 'warm', 'til', 'ec', 'sh', 'gr', 'cp', 'th', 'glow', 'ch', 'pr', 'blk', 'tin', 'pat'];
    /** Draws the photo at w by h. lighter: drawing is slow here and a finger may go on from this look, so a light shader is worth making. Before the first photo is in place it does nothing. */
    function draw(look) {
      if (!F || gone) return; last = look; missed = null; moved = performance.now(); const { sx = 0, sy = 0, fx = 0, fy = 0, px = .5, py = .5, w = cv.width, h, grow = 1, wild = 1, cast = 1, turn = 0, lighter = false } = look, H = h || Math.round(w * F.asp); if (cv.width != w || cv.height != H) { cv.width = w; cv.height = H; } gl.viewport(0, 0, w, H);
      const gw = ss(0, 1, grow), sa = even(EVEN.style, RIM, deg(sx, sy)), r = reach(EVEN.styleR, RIM, sa, Math.min(1, Math.hypot(sx, sy)) * gw), q = rim(sa), am = Math.min(1.12, Math.min(1, r / .85) * wild), V = Object.fromEntries(KEYS.map(k => [k, am * mix((q.a.v || {})[k] || 0, (q.b.v || {})[k] || 0, q.t)])),  A4 = form(fx, fy, gw * wild), fr = Math.max(...A4), [flame, tone, edge, drip] = A4;
      const bands = q.a.bands && q.b.bands ? 1 : 0, tb = bands ? mix(q.a.t, q.b.t, q.t) : 0; const line = k => mix(q.a[k] || 0, q.b[k] || 0, q.t); if (tb < 0) V.gr = am * ss(0, .3, -tb); set('mixF', bands, am); set('mixB', tb, bands ? line('b') : .5); set('kFar', F.far * w);
      set('V1', 0, 0, V.flat, V.gty); V.body = clamp(V.ec > 0 ? V.body * 1.6 - .6 : V.body * 1.8); set('V2', V.body, V.warm, V.til, V.ec); set('V3', 0, V.gr, 0, 0); set('V4', V.glow, V.ch, bands ? line('over') : 0, bands ? line('tear') : 0); set('V5', V.pr, V.blk, 0, 0); set('uPrint', printAt(F.print, clamp(V.pr)), ...F.print.lean); set('uEdge', clamp(Math.max(V.flat, V.pr, V.gr, bands ? am * (1 - line('over')) : 0) * 3)); { const h = Math.atan2(py - .5, px - .5) + .9; set('uCool', Math.cos(h), Math.sin(h)); } set('fo', flame, drip); set('uLtr', clamp(.16 + .6 * V.pap * V.let));
      // colours. Without a chosen ink the photo lends its own accent
      const p = inksAt(px, py), g = p.grade, ownK = 1 - ss(0, .5, Math.hypot(px - .5, py - .5) * 2), rp = p.ramp.map(hex); rp[2] = mix3(rp[2], F.acc, ownK); const [K, D, L, S, P] = rp, duo = g.duo, FIG = hex(p.figure), loudFig = 1 - ss(.2, .5, mixOf(FIG, L, P)), lr = rp.map(lab), xr = inksAt(.5 - .906 * (px - .5) + .423 * (py - .5), .5 - .906 * (py - .5) - .423 * (px - .5)).ramp.map(c => lab(hex(c))), hr = lr.slice(); hr[2] = mix3(lr[2], mix3(lr[1], lr[3], .55), Math.max(ss(.2, .9, duo), 1 - loudFig));
      const sr = [lr[0], mix3(lr[0], lr[1], loudFig), mix3(lr[3], lr[2], loudFig), mix3(lr[4], lr[3], loudFig), lr[4]], expo = 1 + (clamp(Math.log(g.key) / Math.log(F.med), .3, 3) - 1) * (.15 + .7 * duo);
      set('R', w, H); set('INK', ...K); set('PAPER', ...P); set('LOUD', ...L); set('SECOND', ...S); set('DEEP', ...D); set('FIGURE', ...FIG); const FL = mix3(L, S, loudFig); set('FLAT', ...FL); set('LITE', ...mix3(L, P, loudFig)); { const T = mix3(L, S, ss(.75, .95, duo)); set('TWIN', ...mix3(mix3(T, P, loudFig * (1 - clamp(V.tin))), P, clamp(V.glow))); } arr('gr', 3, lr.flat()); arr('hr', 3, hr.flat()); arr('sr', 3, sr.flat()); arr('xr', 3, xr.flat());
      set('gA', g.lo, g.hi, g.sat, g.warm); set('gB', duo, g.top, expo, ss(0, .35, grow)); set('aMark', ss(0, .2, grow) * (1 - ss(.05, .4, r)) * (1 - ss(.02, .8, fr)));
      // the cast: every figure's numbers travel between stations like all the others, and between "all alike" and its own part
      const nf = F.nf, K1 = nf > 1 ? clamp(cast) : 0, ef = turn % nf, inks = { L: mix3(L, S, ss(.75, .95, duo)), S: mix3(L, S, ss(.2, .4, Math.hypot(...S.map((v, i) => v - P[i])))), P, K },      // a photo printed in the loud ink gets its loud figure in the second one
        parts = [0, 1, 2, 3].map(i => { const k = (i + turn) % 4, A = CAST[q.a.name][k], B = CAST[q.b.name][k], one = (st, c, key) => mix(st.v[key] || 0, c[key] || 0, K1), v = Object.fromEntries(PART.map(key => [key, am * mix(one(q.a, A, key), one(q.b, B, key), q.t)]));
        const plain = ss(0, .3, mix(q.a.v.pap || 0, q.b.v.pap || 0, q.t)), ia = inks[A.ink || B.ink], ib = inks[B.ink || A.ink], own = ia ? mix3(ia, ib, ss(.2, .8, q.t)) : FIG; v.rgb = [...own, mix(1, K1, plain)]; v.light = K1 * Math.min(1, v.glow); return v; }), of = (...k) => parts.flatMap(p => k.map(x => x ? p[x] : 0));
      arr('P1', 4, of('pap', 'let', 'sh', 'cp')); arr('P2', 4, of('pat', 'th', 'code', 'fw')); arr('P3', 4, of('sil', 'gold', 'hs', 0)); arr('P4', 4, of('acc', 'dress', 0, 0)); arr('uInk', 4, parts.flatMap(p => p.rgb)); set('uGl', ...parts.map((p, i) => i < nf ? p.light : 0)); set('uCg', ...parts.map((p, i) => i < nf ? p.cp : 0)); set('uCast', K1); seti('uEf', ef);
      // THE SECOND KNOB: an ink for each element, chosen against what lies under it in this style
      if (tone + edge > 0) { const Q = F, st = bands ? am * ss(1, .6, Math.abs(tb)) : 0, flat = clamp(Math.max(V.flat, V.pr * .8, V.gr * .7)), paper = st * (1 - (bands ? line('over') : 0));
        const gd = (c, her) => { const a = lab(c), t = clamp((a[0] - F.lohi[0]) / (F.lohi[1] - F.lohi[0])) ** expo, rm = r => { const u = clamp(her ? t : (1 - (1 - t) * (1 - .62 * duo)) * g.top) * 4, i = Math.min(3, u | 0); return mix3(r[i], r[i + 1], u - i); }; return unlab(mix3([mix(g.lo, g.hi, t), a[1] * g.sat, a[2] * g.sat + g.warm * (.5 + t)], rm(her ? hr : lr), duo)); };     // grade() of the shader
        const gr = gd(Q.cols.ground, 0), her = gd(Q.cols.her, 1), dk = gd(Q.cols.dark, 1), tw = Math.max(V.g1 * (1 - V.ec), 0), ground = [[gr, 1 - Math.max(flat, paper)], [FL, Math.max(V.flat, V.pr)], [mix3(L, P, loudFig), V.gr], [P, paper], [K, Math.max(paper, st)]], twin = [[mix3(L, S, ss(.75, .95, duo)), tw * (1 - V.warm)], [K, tw * V.warm], [P, Math.max(V.g2, tw * V.glow)]];
        const near = ground.map(([c, w]) => [c, w * (1 - .8 * st)]);
        const body = [[gr, 1 - Math.max(flat, paper)], [L, paper], [dk, 1 - V.pap], [her, 1 - Math.max(V.pap, V.cp)], [FIG, V.pap], [K, Math.max(V.pap * .6, V.cp)], [P, V.cp], [FL, Math.max(V.flat, V.pr, V.gr) * .9]];
        set('qA', tone * (1 - .5 * V.th), edge * (1 - .35 * V.ec)); set('qM', Math.max(V.flat, V.pr), Q.dip);
        set('qTone', ...pick([[L, .08], [S, .04], [P, 0], [D, 0]], body, .20)); set('qLine', ...pick([[S, .07], [L, .06], [P, .03], [K, 0]], [[L, st], ...near, ...twin.map(([c, w]) => [c, w * .45])]));
      } else set('qA', 0, 0);
      const G = F.gh;
      // the invented twins go back under the subject as the real figures take their parts; the echo stays, of one figure
      if (G) { const a1 = clamp((V.g1 - .42) / .58), z = Math.max(.35, F.size[ef]); set('uEq', G.dx * a1 * mix(1, z, K1), G.dy * a1 * mix(1, z, K1), mix(mix(1, G.r, a1), 1, K1), 1); } else set('uEq', 0, 0, 1, 1);
      let ghosts = false; if (G) { const a = clamp((V.g1 - .42) / .58) * (1 - K1), b = clamp(V.g2) * (1 - K1), on = 1 + ss(0, .1, a); ghosts = a > 0 || b > 0; arr('gh', 4, [G.dx * a, G.dy * a, mix(1, G.r, a), a > 0 ? on : 0, G.dx * (a + b), G.dy * (a + b), mix(1, G.r ** 2, b), b]); } else arr('gh', 4, new Array(8).fill(0));
      { const some = k => parts.some(p => p[k] > 0), on = (...a) => +a.some(Boolean), til = V.til > 0, pat = some('pat'), dress = some('dress');
        set('uUse', on(bands, til, pat, some('let') && some('pap'), some('gold'), some('fw')), on(til, pat, some('pap'), dress, some('acc')), on(til, pat, dress));
        const form = (flame + drip > 0 ? FORM : 0) | (tone + edge > 0 ? QUIET : 0), several = nf > 1 ? 1 : 0;
        const need = form | bodyFlags(some) | (bands ? BANDS : 0) | (V.ec > 0 ? ECHO : 0) | (til ? TILES : 0) | (ghosts || tb > 0 ? TWINS : 0); let p = lightest(several, need); if (!p) { missed = look; program(several, form & FORM ? ALL : ALL & ~FORM, true); p = lightest(several, need & ~FORM); } if (lighter) prepare(several, list.indexOf(q.a), form); else { clearTimeout(resting); resting = 0; } if (!p) return; use(p); }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    return { ready, expect: photo => { expect(photo); }, setPhoto, warm, draw, gl };
  }
  root.Shhh = { create, stations };
})(globalThis);
