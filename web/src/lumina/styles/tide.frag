#version 300 es
precision highp float;
in vec2 uv;
out vec4 outColor;
uniform vec2 size;
uniform float time, bass, beat, age, strength;
uniform vec3 tint, touch;
uniform sampler2D typeMask;

float hash(vec2 p) {
  vec3 h = fract(p.xyx * vec3(.1031, .103, .0973));
  h += dot(h, h.yzx + 33.33);
  return fract((h.x + h.y) * h.z);
}
float noise(vec2 p) {
  vec2 a = floor(p), b = fract(p);
  b = b*b*(3.-2.*b);
  return mix(mix(hash(a), hash(a+vec2(1,0)), b.x),
             mix(hash(a+vec2(0,1)), hash(a+1.), b.x), b.y);
}
float mist(vec2 p) {
  return .52*noise(p) + .27*noise(p*2.14) + .14*noise(p*4.33) + .07*noise(p*9.1);
}

float stars(vec2 p) {
  vec2 cell = floor(p);
  float seed = hash(cell);
  vec2 delta = fract(p) - .2 - .6*vec2(hash(cell+5.), hash(cell+19.));
  float light = 1.-smoothstep(.004,.064,length(delta));
  return light * smoothstep(.76,1.,seed) * (.66+.34*sin(seed*288.+time*1.6));
}

vec3 sky(vec2 p, float aspect) {
  vec3 night = vec3(.017,.039,.116);
  vec3 dawn = vec3(.12,.43,.60) + tint*.075;
  vec3 c = mix(night,dawn,exp(-6.3*p.y));
  c += vec3(.60,.24,.18) * exp(-32.*p.y);
  c += vec3(.78,.9,1.) * (stars(p*40.) + .66*stars(p*79.)) * smoothstep(.04,.34,p.y);
  // Silvery halo and lunar highlands. Use screen-space units to keep the moon round.
  vec2 m = (p-vec2(0,.333))/min(.099,.16*aspect);
  float r = length(m);
  c += vec3(.16,.37,.56) * (exp(-r*.68)+.45*exp(-abs(r-1.)*5.));
  c += vec3(.44,.63,.69)*exp(-abs(r-1.)*17.);
  if (r < 1.03) {
    float land = mist(m * 3.8 + 5.) + .17*mist(m*29.);
    float shade = smoothstep(.43,.8,land) * .18;
    vec3 moon = vec3(1.08,1.09,1.03) - shade - .045*m.y;
    c = mix(c,moon,1.-smoothstep(.988,1.012,r));
  }
  // Cloud banks blow across at different depths, clearing above the water.
  vec2 q = p*vec2(3.8,19.) + vec2(time*.016,7.2);
  float clouds = mist(q + .6*noise(q*.53));
  float bank = smoothstep(.49,.84,clouds)*smoothstep(.02,.22,p.y);
  c = mix(c,vec3(.16,.24,.37)+.3*exp(-r*.64)+.15*tint,bank*.72);
  // Two receding headlands on either side of the bay.
  for (int i=0;i<2;i++) {
    float n = float(i);
    float h = (.036+.105*mist(vec2(p.x*6.,2.+12.*n))) *
      smoothstep(.18+.10*n,.57,abs(p.x)/aspect) - .024*n;
    h += .005*noise(vec2(p.x*130.,n));
    c = mix(c,mix(vec3(.12,.23,.34),vec3(.028,.09,.17),n),1.-smoothstep(h,h+.002,p.y));
  }
  return c;
}

vec3 ocean(vec2 p) {
  float d = -p.y;
  // Projection onto a horizontal plane. Cross swells break the reflected light into facets.
  vec2 q = vec2(p.x,1.0) / (d+.095);
  float a = noise(q*vec2(4.,2.3) + vec2(time*.22,-time*.54));
  float b = noise(q*vec2(8.,6.) + vec2(-time*.45,-time*.92) + a*1.8);
  float ripple = noise(q*vec2(23.,16.) + time*.67 + 2.*b);
  float wave = .5*a+.33*b+.17*ripple;
  float wake = (d-.028) - age*.24;
  float ring = sin(wake*152.)*exp(-abs(wake)*29.)*strength;
  // A tap launches an elliptical wave packet in the surface plane.
  float splash = 0.;
  if (touch.z < 2.) {
    vec2 delta = (uv-touch.xy)*vec2(size.x/size.y,2.8);
    float front = length(delta)-touch.z*.28;
    splash = cos(129.*front)*exp(-abs(front)*28.)*(1.-touch.z*.5);
  }
  wave += .078*ring + .23*splash;
  float x = p.x+(b-.5)*(.06+.23*d);
  float path = exp(-abs(x)/(.054+d*.16));
  vec3 water = mix(vec3(.043,.19,.31),vec3(.006,.023,.076),smoothstep(.0,.4,d));
  water *= .32+1.22*wave;
  water += vec3(.08,.31,.46)*path*(wave+.32*bass);
  water += vec3(.10,.28,.38)*smoothstep(.57,.83,wave)*(1.-d);
  float sparkle = smoothstep(.54,.84,.55*ripple+.45*b+.08*a);
  water += vec3(.88,.99,1.)*sparkle*path*(1.44+.42*beat);
  water *= 1.-.52*smoothstep(.09,.14,d)*(1.-smoothstep(.20,.29,d));
  water += vec3(.32,.66,.78)*max(0.,splash);
  water += vec3(.5,.74,.85)*exp(-d*115.)*(.18+.58*path);
  // The mask holds the actual typeset line. Sample it upside down in the moving water.
  float shift = (wave-.5)*(.046+d*.37);
  vec2 st = vec2(uv.x+shift*.22,1.-(d-.025+shift)/.25);
  float reflection = texture(typeMask,st).a * smoothstep(.002,.026,d);
  water += mix(vec3(.75,.94,1.),tint,.24) * reflection *
    (.14+.45*ripple) * (1.-smoothstep(.055,.135,d));
  return water;
}

void main() {
  float aspect = size.x/size.y;
  vec2 p = (uv-vec2(.5,.44))*vec2(aspect,1.);
  vec3 color = p.y > 0. ? sky(p,aspect) : ocean(p);
  color *= 1.-.62*dot(uv-.5,uv-.5);
  color += (hash(gl_FragCoord.xy)-.5)/165.;
  outColor = vec4(color,1.);
}
