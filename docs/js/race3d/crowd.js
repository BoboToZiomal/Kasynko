/* Kibice patrzą w stronę +Z. Jeden model na grupę instancji, również dla oczu,
   dłoni i chorągiewek. Ruch na GPU zachowuje punkty obrotu barków. */
import * as THREE from '../../vendor/three/three.module.min.js';
import { mergeGeometries } from '../../vendor/three/addons/BufferGeometryUtils.js';
import { VARIANTS } from './variants.js';

const V = (x,y,z) => new THREE.Vector3(x,y,z);
const BLACK = 0x150f1a, GOLD = 0xca8945, BONE = 0xe9cb9e;
const TYPES = ['imp','reaper','guard','skull','fan'];

function spectator(type, low) {
  const parts = [];
  // Kanały motion oznaczają stronę ramienia, udział koloru stajni i emisję.
  function part(g, color, arm=0, dye=0, glow=0) {
    const n = g.attributes.position.count;
    const c = new THREE.Color(color);
    const colors = new THREE.BufferAttribute(new Float32Array(3*n),3);
    const motion = new THREE.BufferAttribute(new Float32Array(3*n),3);
    for (let i=0; i<n; i++) {
      colors.setXYZ(i,c.r,c.g,c.b);
      motion.setXYZ(i,arm,dye,glow);
    }
    g.setAttribute('color',colors);
    g.setAttribute('motion',motion);
    parts.push(g);
  }
  const ellipsoid = (x,y,z,w,h,d) => new THREE.SphereGeometry(1,low?5:8,low?3:5)
    .scale(w,h,d).translate(x,y,z);
  const shaft = (a,b,r,t) => {
    const dir = b.clone().sub(a);
    const g = new THREE.CylinderGeometry(t,r,dir.length(),6);
    return g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0,1,0),dir.normalize()))
      .translate((a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2);
  };
  const hood = type==='reaper', guard = type==='guard', imp = type==='imp';
  const face = imp ? 0xb73024 : guard || hood ? BLACK : BONE;
  const coat = hood ? 0x372039 : guard ? 0x403849 : 0xededed;
  const dye = hood || guard ? 0 : .76;
  for (const s of [-1,1]) {
    if (!hood) {
      part(shaft(V(.106*s,.055,0),V(.073*s,.44,0),.057,.082),BLACK);
      part(ellipsoid(.11*s,.055,.04,.074,.054,.113),BLACK);
    }
    const shoulder = V(.176*s,.66,0), elbow = V(.285*s,.81,.062), hand = V(.31*s,1.02,.16);
    part(shaft(shoulder,elbow,.08,.055),coat,s,dye);
    part(shaft(elbow,hand,.055,.038),guard ? 0x6a5560 : face,s);
    part(ellipsoid(hand.x,hand.y,hand.z,.063,.071,.06),guard ? GOLD : face,s);
    if (guard) part(ellipsoid(.191*s,.67,0,.117,.093,.132),GOLD);
  }
  part(shaft(V(0,hood?.01:.32,0),V(0,.52,0),hood?.28:.164,.137),coat,0,dye);
  part(shaft(V(0,.44,0),V(0,.694,0),.135,.216),coat,0,dye);
  part(shaft(V(0,.406,0),V(0,.459,0),.16,.155),BLACK);
  part(ellipsoid(0,.432,.151,.044,.035,.017),GOLD);
  part(ellipsoid(0,.704,0,.218,.064,.186),0xffffff,0,1);
  part(ellipsoid(0,.891,0,.168,.184,.153),face);
  if (hood) {
    part(ellipsoid(0,.915,-.046,.213,.233,.185),coat);
    part(shaft(V(0,1,-.068),V(-.093,1.25,-.17),.15,.003),coat);
    part(ellipsoid(0,.88,.092,.146,.152,.073),BLACK);
  } else if (guard) {
    part(shaft(V(0,.946,0),V(0,1.116,0),.197,.124),0x6b5555);
    part(shaft(V(0,.937,0),V(0,.97,0),.201,.196),GOLD);
    part(ellipsoid(0,1.129,-.042,.045,.138,.19),0xffffff,0,1);
    part(new THREE.BoxGeometry(.034,.151,.03).translate(0,.893,.158),GOLD);
  } else if (imp) {
    for (const s of [-1,1]) {
      const bend = V(s*.215,1.076,0);
      part(shaft(V(s*.095,.973,0),bend,.069,.042),0x542131);
      part(shaft(bend,V(s*.224,1.22,-.047),.043,.001),GOLD);
      part(shaft(V(s*.11,.881,0),V(s*.268,.959,0),.049,.001),face);
    }
  } else {
    part(new THREE.BoxGeometry(.175,.097,.119).translate(0,.756,.06),BONE);
    part(new THREE.BoxGeometry(.125,.018,.02).translate(0,.766,.121),BLACK);
    part(shaft(V(0,.82,.142),V(0,.863,.151),.021,.001),BLACK);
  }
  for (const s of [-1,1]) {
    if (!hood && !guard) part(ellipsoid(.067*s,.9,.13,.057,.058,.031),BLACK);
    part(ellipsoid(.066*s,.9,.164,.032,imp?.016:.024,.013),0xffb444,0,0,1);
  }
  if (type==='fan') {
    part(shaft(V(.31,.959,.16),V(.31,1.62,.16),.012,.012),GOLD,1);
    part(new THREE.BoxGeometry(.42,.255,.014,6,1,1).translate(.517,1.47,.16),0xffffff,1,1);
    part(new THREE.BoxGeometry(.417,.038,.019,6,1,1).translate(.517,1.47,.16),0xffe6aa,1);
  }
  const g = mergeGeometries(parts);
  parts.forEach(p => p.dispose());
  return g;
}

export function createCrowd({stands, seats, random, low, keep}) {
  const uniforms = { crowdTime:{value:0}, excitement:{value:0}, packX:{value:0}, exposureCrowd:{value:1} };
  const material = keep(new THREE.MeshLambertMaterial({vertexColors:true}));
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `
      uniform float crowdTime, excitement, packX;
      attribute vec3 motion;
      attribute vec3 fanColor;
      attribute float flagBearer;
      varying float glint;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 seat = instanceMatrix[3].xyz;
      float seed = seat.x*3.71 + seat.z*9.37;
      float distanceX = packX - seat.x;
      float cheer = excitement * (0.18 + 0.82*(1.0-smoothstep(2.0,16.0,abs(distanceX-2.0))));
      float phase = crowdTime*(3.4+mod(seed,2.4)) + seed;
      float wave = sin(phase);
      float side = motion.x;
      if (side != 0.0) {
        vec3 pivot = vec3(.176*side,.66,0.);
        vec3 arm = position-pivot;
        float style = mod(seed+side*1.3,4.);
        float lift = clamp(cheer*1.48 + .21*wave + .07*style,0.,1.);
        float angle = mix(2.45, .32, lift);
        if (style > 2.85) angle = .62+.34*sin(phase*1.34);
        if (flagBearer > .5 && side > 0.) angle = .46 + .34*sin(phase) - .24*cheer;
        if (position.y>1.3) arm.z += .092*sin(phase*1.8-position.x*9.)*(position.x-.31)*2.4;
        float c = cos(angle), s = sin(angle);
        arm.yz = mat2(c,s,-s,c)*arm.yz;
        arm.x += arm.y*.31*sin(phase+side);
        transformed = pivot+arm;
      }
      float turn = clamp(distanceX*.038,-.5,.5)*smoothstep(.34,.7,position.y);
      transformed.xz = mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*transformed.xz;
      transformed.x += .048*position.y*sin(phase*.56);
      transformed.y += .017*position.y*wave + .19*cheer*pow(max(0.,wave),2.);
      vColor.rgb *= mix(vec3(1.),fanColor,motion.y);
      glint = motion.z;
    `);
    shader.fragmentShader = 'uniform float exposureCrowd; varying float glint;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', 'outgoingLight = outgoingLight*exposureCrowd + glint*vec3(.98,.34,.06);\n#include <opaque_fragment>');
  };
  const palette = Object.values(VARIANTS).map(v => new THREE.Color(v.silk));
  const rows = TYPES.map(()=>[]);
  for (const seat of seats) {
    const n = random();
    rows[n<.31?0:n<.55?1:n<.72?2:n<.93?3:4].push(seat);
  }
  const shadeGeo = keep(new THREE.CircleGeometry(1,8).rotateX(-Math.PI/2));
  const shadeMat = keep(new THREE.MeshBasicMaterial({color:0x100916,transparent:true,opacity:.63,depthWrite:false}));
  const shadows = [];
  const batches = rows.map((row,i) => {
    const g = keep(spectator(TYPES[i],low));
    const colors = new THREE.InstancedBufferAttribute(new Float32Array(row.length*3),3);
    g.setAttribute('fanColor',colors);
    const flags = new Float32Array(row.length).fill(TYPES[i] === 'fan' ? 1 : 0);
    g.setAttribute('flagBearer',new THREE.InstancedBufferAttribute(flags,1));
    const people = keep(new THREE.InstancedMesh(g,material,row.length));
    const shade = low ? null : keep(new THREE.InstancedMesh(shadeGeo,shadeMat,row.length));
    if (shade) {
      stands.add(shade);
      shadows.push(shade);
    }
    const pose = new THREE.Object3D();
    // Losowa kolejność zachowuje widzów w każdym sektorze po obniżeniu jakości.
    for (let j=row.length-1;j>0;j--) {
      const k = Math.floor(random()*(j+1));
      [row[j],row[k]] = [row[k],row[j]];
    }
    row.forEach(({x,y,z},j) => {
      const h = .83+.38*random(), w = .82+.29*random();
      pose.position.set(x,y,z);
      pose.rotation.y = (random()-.5)*.49;
      pose.scale.set(w,h,w);
      pose.updateMatrix();
      people.setMatrixAt(j,pose.matrix);
      if (shade) shade.setMatrixAt(j,pose.matrix.makeScale(.32*w,1,.195*w).setPosition(x,y+.008,z));
      const color = palette[Math.floor(random()*palette.length)];
      const value = .32+.59*random();
      colors.setXYZ(j,color.r*value,color.g*value,color.b*value);
    });
    stands.add(people);
    return people;
  });
  return {
    update(t,hype,focus,closeUp) {
      uniforms.exposureCrowd.value = closeUp ? .89 : .38;
      uniforms.crowdTime.value = t;
      uniforms.excitement.value = hype;
      uniforms.packX.value = focus;
    },
    setDensity(k) {
      for (const batch of [...batches,...shadows]) batch.count = Math.round(batch.instanceMatrix.count*k);
    },
  };
}
