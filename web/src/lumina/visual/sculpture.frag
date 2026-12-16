#version 300 es
precision highp float;
precision highp int;
uniform int shape, pass;
uniform vec3 base, edge;
uniform float time, treble, beat, paper;
in vec3 position, normal;
in vec2 uv;
flat in float layer;
in float flash;
out vec4 color;

float band(float d, float width) { return exp(-d*d/(width*width)); }
float lines(float x, float width) {
  float aa = max(fwidth(x)*.5,.001);
  float d = abs(fract(x+.5)-.5);
  return (1.-smoothstep(width-aa,width+aa,d))*(1.-smoothstep(.38,.65,aa));
}

void main() {
  vec3 pearl = vec3(1.,.982,.929);
  if (pass == 1) {
    vec2 xy = gl_PointCoord*2.-1.;
    float d = length(xy);
    if (d > 1.) discard;
    if ((shape == 1 && layer < 5.) || (shape == 2 && layer < 96.)) {
      vec3 n = vec3(xy,sqrt(1.-d*d));
      float l = dot(n,normalize(vec3(-.5,-.64,.65)));
      vec3 body = mix(base*.25,vec3(1.,.72,.29),.5+.5*l);
      color = vec4(body+pearl*(pow(max(l,0.),14.)+.55*pow(d,6.)),1.);
    } else {
      color = vec4(mix(pearl,edge,.26+paper*.7),flash*(band(d,.4)+.16*band(d,.85)));
    }
    return;
  }

  // A translucent sheet of fine luminous threads, drawn back to front.
  if (shape == 3) {
    float filament = lines(uv.y*62.,.075);
    float crest = smoothstep(-.43,.52,position.y);
    float hot = band(position.x-1.6*sin(.66*time+uv.y*2.),.32);
    vec3 tint = mix(base,edge,crest);
    vec3 lit = mix(tint,pearl, (.21+.44*crest+.31*hot+beat*.23)*(1.-paper));
    float fade = sin(uv.x*3.14159)*sin(uv.y*3.14159);
    color = vec4(lit,fade*(.11+.21*crest+filament*.71+hot*.17));
    return;
  }

  vec3 v = normalize(vec3(0.,0.,7.4)-position);
  vec3 n = normalize(normal);
  if (dot(n,v)<0.) n = -n;
  vec3 r = reflect(-v,n);
  float rim = pow(max(0.,1.-dot(n,v)),2.3);
  float facing = dot(n,normalize(vec3(-.48,.71,.56)));
  float u = uv.x*6.283185;
  float q = abs(uv.y*2.-1.);
  // Two softboxes, a narrow strip light and a warm reflected horizon.
  float key = band(r.y-.43*r.x-.55,.28);
  float strip = band(r.x+.32*r.y+.56,.075);
  float fill = band(r.y+.68,.16);
  float gloss = .36*key+.46*strip+.27*fill;
  float shift = .5+.5*sin(2.*u-time*.5+2.3*n.y);
  vec3 tint = mix(base,edge,shift);
  vec3 ink = mix(base*.23,vec3(.08,.045,.16),.41);
  vec3 body = mix(ink,tint,.35+.34*facing+.22*r.y+.13*position.z);
  body += tint*(.22+.27*rim);
  float sheen = .8*rim+gloss;
  if (shape == 0) {
    float fibre = lines(uv.y*52.,.14);
    float hem = smoothstep(.958,.99,q);
    float light = pow(max(0.,cos(3.*u-time*1.68)),12.);
    body += tint*(.15*fibre+.24*light);
    sheen += .48*hem + (.12+treble*.36)*fibre + (.16+.46*beat)*light;
    if (layer > .5) sheen += .39;
  } else if (shape == 1 && layer == 0.) {
    // Swirling cloud bands beneath a polished shell.
    vec3 p = position*5.;
    float a = p.y+.49*p.x+.55*sin(1.6*p.x+time*.5+sin(p.z*2.));
    float b = a+.22*cos(3.*a+p.z-time*.42)+.06*sin(9.*a+2.*p.x);
    float cloud = .5+.5*sin(4.*b+.52*sin(13.*b)+.16*sin(38.*b));
    body = mix(ink,mix(base,edge,cloud),.38+.52*facing);
    body += edge*(.12*cloud+.38*rim);
    sheen = .12*cloud+.21*key+.26*strip+1.22*rim+.14*fill+.35*pow(max(facing,0.),24.);
  } else if (shape == 1) {
    float dash = lines(uv.x*112.,.09);
    vec3 gold = mix(vec3(.99,.7,.34),edge,.28);
    body = mix(gold*.16,gold,.52+.42*sin(u*3.+time*.5));
    sheen = .1+gloss+.24*dash+.47*smoothstep(.6,1.,q);
  } else {
    float vein = lines(uv.y*24.+.25*sin(uv.x*7.+layer),.1);
    float fold = .5+.5*cos(uv.y*18.85);
    float tip = smoothstep(.26,1.,uv.x);
    body = mix(base*.58, mix(base,edge,tip*.73),.59+.38*facing+.19*tip);
    body *= .88+.19*tip+.055*fold+.07*vein;
    sheen = .09+.46*tip+.13*rim+.15*gloss+.23*smoothstep(.94,1.,q);
  }
  body = mix(body,pearl,clamp(sheen*(1.-paper*.38),0.,1.));
  color = vec4(body,1.);
}
