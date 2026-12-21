// Miniatury renderowane tylko przy tworzeniu atlasu. Jednostki odpowiadają siatce 100 × 100.
// Koła roweru i wózka są ruchomymi warstwami bębnów.
import * as T from '../../vendor/three/three.module.min.js';
import { plate } from './textures.js';

export function renderSymbols(renderer, size, keys) {
  const sc = new T.Scene(), camera = new T.OrthographicCamera(0, 300, 300, 0, 1, 600);
  camera.position.z = 300;
  sc.add(new T.HemisphereLight(0xfffaff, 0xb6b8eb, 1.65));
  for (const [x,y,z,lum] of [[-4,6,5,2.1],[4,2,-3,3]]) {
    const light = new T.DirectionalLight(0xfff7df,lum);
    light.position.set(x,y,z);
    sc.add(light);
  }
  const ivory = 0xfff3cd, ink = 0x182338, chrome = 0xa2c8dd, red = 0xe63234, gold = 0xffac13;
  const mats = new Map();
  keys.forEach((key,i) => {
    const group = new T.Group();
    group.position.set(50+i%3*100,250-100*Math.floor(i/3),0);
    sc.add(group);
    const add = (geo,col,x,y,z) => {
      if (!mats.has(col)) mats.set(col,new T.MeshStandardMaterial({color:col,roughness:.36,metalness:col === chrome ? .36 : .04}));
      const obj = new T.Mesh(geo,mats.get(col));
      obj.position.set(x,y,z);
      group.add(obj);
      return obj;
    };
    const box = (x,y,z,w,h,d,c) => add(new T.BoxGeometry(w,h,d),c,x,y,z);
    const oval = (x,y,z,w,h,d,c) => add(new T.SphereGeometry(1,20,12),c,x,y,z).scale.set(w,h,d);
    const bar = (x,y,u,v,r,c,z=0) => {
      const o = add(new T.CapsuleGeometry(r,Math.hypot(u-x,v-y),4,12),c,(x+u)/2,(y+v)/2,z);
      o.rotation.z = Math.atan2(y-v,x-u)+Math.PI/2;
    };
    const label = (text,x,y,z,w,h,bg,fg) => {
      const map = plate(text,{bg,fg,w:384,h:144,size:107});
      const o = new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map}));
      o.position.set(x,y,z); group.add(o);
    };
    switch (key) {
      case 'h1':
        group.rotation.set(.16,-.25,-.09);
        add(new T.TorusGeometry(17,5,10,24),gold,18,-2,0);
        add(new T.CylinderGeometry(23,25,57,32),gold,-7,-4,0);
        for (const y of [-32,23]) add(new T.CylinderGeometry(26,26,5,32),ivory,-7,y,0);
        for (const x of [-21,-7,7]) bar(x,-24,x,15,2.5,0xffd53a,Math.abs(x+7)>0?19:23);
        for (const [x,y,r] of [[-24,24,10],[-11,30,12],[2,31,9],[12,24,10]]) oval(x,y,8,r,r,16,ivory);
        bar(-15,23,-15,10,4,ivory,23);
        break;
      case 'h2':
        group.rotation.set(.18,-.34,0);
        box(0,2,0,81,42,29,ivory);
        box(0,8,0,82,20,30,ink);
        for (let x=-32;x<=32;x+=16) box(x,9,16,12,15,2,0x55bdf2);
        box(41,9,0,2,16,26,0x74caf4);
        box(0,-10,0,83,12,31,red);
        box(0,24,0,81,4,30,chrome);
        for(const x of [-26,26]) {
          oval(x,-20,14,10,10,5,ink); oval(x,-20,19,5,5,2,chrome);
        }
        for(const z of [-10,10]) oval(42,-11,z,2,4,4,0xffec6c);
        label('PKS',0,-10,16,28,12,'#ba1924','#ffffff');
        break;
      case 'h3':
        for(const p of [[-26,-16,-13,14],[-26,-16,1,-15],[1,-15,-13,14],[-13,14,16,14],[1,-15,16,14],[26,-16,13,24]]) bar(...p,3.3,0x55f781);
        bar(-22,20,-9,20,4,ivory); bar(10,25,23,25,3,chrome);
        oval(1,-15,3,6,6,3,gold);
        break;
      case 'h4':
        bar(-38,25,-20,25,4,red); bar(-20,25,-12,-21,3,chrome); bar(-12,-21,22,-21,3,chrome);
        box(3,14,0,12,19,9,0x4bd27e); oval(18,16,0,8,9,7,red);
        bar(28,6,34,25,5,0xffbf4b);
        for(const y of [-8,3,14]) bar(-17,y,32+y*.2,y,2.5,ivory,9);
        for(let x=-15;x<=33;x+=12) bar(x,-8,x+2,14,2,chrome,10);
        break;
      case 'l1':
        group.rotation.set(.11,-.48,.45);
        oval(0,0,0,20,41,7,0x2871ff);
        oval(0,3,4,17,36,5,0x1644bf);
        for(const s of [-1,1]) bar(0,15,16*s,-2,4,ivory,10);
        break;
      case 'l2':
        group.rotation.set(.34,-.31,0);
        for(const x of [-29,29]) {
          box(x,3,-8,6,45,5,chrome);
          box(x,-19,10,6,24,6,chrome);
          box(x,-29,10,11,4,10,ivory);
        }
        for(const y of [8,23]) box(0,y,-4,80,12,6,0xe68c38);
        for(const z of [1,13]) box(0,-6,z,83,6,11,0xffbd63);
        for(const x of [-29,29]) for(const y of [8,23]) oval(x,y,0,2,2,1,ink);
        break;
      case 'l3':
        group.rotation.set(.18,-.32,-.1);
        for(const z of [-9,9]) add(new T.TorusGeometry(14,3,8,24),ivory,0,23,z);
        box(0,-6,0,52,55,23,ivory);
        box(0,14,0,53,8,24,red);
        label('MARKET',0,-5,12,48,16,'#fff5cf','#08602c');
        break;
      case 'l4':
        group.rotation.set(.13,-.42,.19);
        bar(-9,29,-9,-18,14,ivory);
        bar(-9,-18,19,-26,14,ivory);
        for(const y of [24,34]) add(new T.CylinderGeometry(15,15,6,20),red,-9,y,0);
        oval(21,-26,0,13,14,14,red);
        break;
      case 'S':
        group.rotation.set(.08,-.13,.08);
        for(const a of [-.54,.54]) bar(-30*Math.sin(a),-34,30*Math.sin(a),34,4,red);
        box(0,0,0,87,46,8,gold);
        label('BITKA',0,0,5,80,38,'#260f16','#ffdb62');
        break;
    }
  });
  const n = 3*size, target = new T.WebGLRenderTarget(n,n,{samples:4});
  target.texture.colorSpace = T.SRGBColorSpace;
  const prev = renderer.getRenderTarget(), color = renderer.getClearColor(new T.Color()), alpha = renderer.getClearAlpha();
  const data = new Uint8Array(n*n*4);
  try {
    renderer.setRenderTarget(target); renderer.setClearColor(0,0); renderer.clear(); renderer.render(sc,camera);
    renderer.setRenderTarget(prev);
    renderer.readRenderTargetPixels(target,0,0,n,n,data);
  } finally {
    renderer.setRenderTarget(prev); renderer.setClearColor(color,alpha);
    target.dispose();
    sc.traverse(o => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (o.material.map) { o.material.map.dispose(); o.material.dispose(); }
    });
    mats.forEach(m => m.dispose());
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer),n,n),0,0);
  return (g,i,x,y,w) => {
    g.save(); g.translate(x,y+w); g.scale(1,-1);
    g.drawImage(canvas,i%3*size,(2-Math.floor(i/3))*size,size,size,0,0,w,w);
    g.restore();
  };
}
