#version 300 es
precision highp float;
uniform vec2 grid;
uniform vec2 scale;
uniform float height, portrait, firstLayer;
uniform int shape, pass;
uniform float bands[16];
uniform float time, bass, mid, treble, beat;
out vec3 position, normal;
out vec2 uv;
flat out float layer;
out float flash;

const float TAU = 6.2831853;
mat2 rot(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c,s,-s,c);
}
float hash(float i) { return fract(sin(i*78.233+2.16)*43758.5); }

// Interpolate adjacent log-frequency bands without creases in the normals.
float response(float t) {
  float x = clamp(t,0.,1.)*15.;
  int i = int(x);
  return mix(bands[i],bands[min(15,i+1)],smoothstep(0.,1.,fract(x)));
}

// A continuous folded ribbon. The two crossings are separated along Z.
// Offset the selvedges along the same curved section as the woven surface.
vec3 silk(float a, float v, float id) {
  float s = sin(a), c = cos(a);
  float bend = .22*sin(time*.53);
  vec3 p = vec3(1.18*s, (.37+.067*bass)*sin(2.*a+bend) + .045*s, .61*c);
  vec3 axis = normalize(vec3(1.18*c, (.74+.134*bass)*cos(2.*a+bend)+.045*c,-.61*s));
  vec3 front = normalize(cross(axis,vec3(0,1,0)));
  vec3 side = cross(front,axis);
  float energy = response(.5+.5*c);
  float twist = .39*energy+a-time*.53+.56*sin(3.*a+time*.61)+.36*mid*sin(5.*a-time);
  float width = .235 + .041*cos(3.*a+time*.72) + .035*bass + .043*energy + .027*beat;
  float q = v*2.-1.;
  if (id > 0.) q = sign(id-1.5)*(1.19+.085*sin(4.*a+time)) + .012*q;
  vec2 section = rot(twist)*vec2(q,.45*q*q+.075*sin(4.*q+3.*a+time));
  p += (side*section.x+front*section.y)*width;
  p.xz = rot(.26*sin(time*.39))*p.xz;
  p.xy = rot(.075+.083*sin(time*.36)+portrait*.75)*p.xy;
  return p*.97;
}

vec3 orbit(float a, float v, float id) {
  if (id < .5) {
    float lat = TAU*.5*(v-.5);
    vec3 n = vec3(cos(a)*cos(lat),sin(lat),sin(a)*cos(lat));
    float ripples = sin(5.*n.x+time)*sin(6.*n.y-time*.77)*cos(4.*n.z+time);
    return n*(.49+.067*bass+.018*beat+(.005+.009*mid)*ripples);
  }
  float radius = .69 + .082*id + .055*response(id*.18) + .028*beat + (.014+.018*mid)*sin(a*3.+time+id*.47);
  float width = id == 3. ? .045 : (id == 1. || id == 5. ? .012 : .0045);
  float q = 2.*v-1.;
  vec3 p = vec3(cos(a),0,sin(a))*(radius+width*q);
  p.y = width*(1.-q*q)*.45;
  p.yz = rot(.32+.16*sin(time*.35+.35*id))*p.yz;
  p.xy = rot(.32+.11*cos(time*.48)+.035*id)*p.xy;
  return p;
}

// Three staggered whorls. Curl the tip backwards and cup each petal at the edges.
vec3 flower(float u, float v, float id) {
  float tier = floor(id/10.);
  float q = v*2.-1.;
  float a = TAU*.1*id+tier*.315+time*(.09+.025*tier);
  float open = .80-.166*tier+.056*bass+.072*response(fract(id*.38197))+.032*beat+.035*sin(time+id*2.);
  float arc = sqrt(max(0.,4.*u*(1.-u)));
  float w = arc*(.12+.27*u);
  float r = (.06+.95*u-.035*q*q*u*arc)*open;
  float z = .095*tier+.15*sin(u*3.6)+(.13*q*q+.073*q)*u*arc;
  z += u*u*(.19*tier+.064*sin(id*7.+time*.76)+.13*mid);
  vec3 p = vec3(r,q*w*open,z);
  p.xy = rot(a+.26*u)*p.xy;
  p.yz = rot(-.25+.13*sin(time*.4))*p.yz;
  return p;
}

vec3 sea(float u, float v) {
  float x = (u-.5)*4.;
  float z = (v-.5)*1.8;
  float swell = sin(x*2.7+z*2.5-time*.76) + .54*cos(x*4.-z*3.+time*.94);
  float y = (.22+.11*bass+.055*beat+.105*response(u))*swell;
  y += (.055+.11*mid)*sin(x*6.5-z*4.2+time*1.45);
  y += (.014+.04*treble)*sin(x*13.+z*9.+time*2.4);
  return vec3(x,.89*y*(1.-.18*x*x)-z*.24,z);
}

vec3 surface(vec2 st, float id) {
  if (shape == 0) return silk(st.x*TAU,st.y,id);
  if (shape == 1) return orbit(st.x*TAU,st.y,id);
  if (shape == 2) return flower(st.x,st.y,id);
  return sea(st.x,st.y);
}

void main() {
  float i = float(gl_VertexID);
  layer = firstLayer+float(gl_InstanceID);
  uv = vec2(mod(i,grid.x+1.),floor(i/(grid.x+1.)))/grid;
  flash = 1.;
  gl_PointSize = 1.;
  if (pass == 0) {
    position = surface(uv,layer);
    if (shape == 3) {
      normal = vec3(0,0,1);
    } else {
      // The petal tips and the poles of the sphere collapse to points.
      // Sample just inside the boundary so the tangent plane stays defined.
      vec2 st = clamp(uv,.0006,.9994);
      vec2 d = vec2(.0004,0.);
      vec3 du = surface(st+d,layer)-surface(st-d,layer);
      vec3 dv = surface(st+d.yx,layer)-surface(st-d.yx,layer);
      normal = normalize(cross(du,dv));
    }
  } else {
    layer = i;
    float f = hash(i), g = hash(i+117.), h = hash(i+513.);
    float a = TAU*f+time*(.09+.21*h);
    position = vec3(1.56*cos(a),.79*sin(a),sin(a*2.+h*TAU))*(.54+.61*g);
    flash = (.56+.44*sin(17.*i+time*(1.+2.*h)))*(.52+treble+beat*.38);
    float size = 2.+8.*pow(h,5.);
    if (shape == 1 && i < 5.) {
      position = orbit(a+time*.38,.5,i+1.);
      position.z += .032;
      size = 23.+30.*h;
      flash = 1.;
    } else if (shape == 2 && i < 96.) {
      float r = .135*sqrt(i/96.);
      position = vec3(r*cos(i*2.4),r*sin(i*2.4)+.067,.34-r*r*2.);
      size = 9.+6.*h;
      flash = .95;
    } else if (shape == 3) {
      uv = vec2(f,g);
      position = sea(f,g);
      position.y += h*h*h*(.32+.32*treble);
      flash *= sin(f*3.14159)*(1.-smoothstep(.76,1.,abs(position.y)));
    }
    gl_PointSize = max(1.,size*scale.y*height/800.);
    normal = vec3(0,0,1);
  }
  if (pass == 1) flash *= 1.-smoothstep(.76,1.,length(position.xy*scale));
  float w = 1.-.135*position.z;
  gl_Position = vec4(position.xy*scale,-position.z*.35,w);
}
