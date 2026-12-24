/**
 * Paints the picture atlas in the colours of the season. The graphics card
 * copies the whole atlas once and looks every pixel's colour up in a table, so
 * the map itself is not rebuilt and there is only one set of pictures to load.
 */
import { BufferImageSource, Container, GlProgram, Mesh, MeshGeometry, RenderTexture, Shader, Texture, UniformGroup, type Renderer } from 'pixi.js';
import { TABLE, colourTable, looksAt, type Look } from '../art/seasons.ts';
import { dateOf } from '../sim/calendar.ts';
import { isWarm } from '../sim/weather.ts';
import type { World } from '../sim/world.ts';

/** Colours move in this many steps from one season to the next. */
const STEPS = 24;

const VERTEX = `#version 300 es
in vec2 aPosition;
in vec2 aUV;
out vec2 vUV;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vUV = aUV;
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
in vec2 vUV;
out vec4 finalColor;
uniform sampler2D uAtlas;
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float uMix;
void main() {
  ivec2 size = textureSize(uAtlas, 0);
  vec4 c = texelFetch(uAtlas, ivec2(vUV * vec2(size)), 0);
  if (c.a > 0.99) {
    ivec3 k = ivec3(c.rgb * 255.0 + 0.5) / 4;
    ivec2 at = ivec2((k.b % 8) * 64 + k.r, (k.b / 8) * 64 + k.g);
    vec4 a = texelFetch(uFrom, at, 0);
    vec4 b = texelFetch(uTo, at, 0);
    c.rgb = mix(a.a > 0.5 ? a.rgb : c.rgb, b.a > 0.5 ? b.rgb : c.rgb, uMix);
  }
  finalColor = c;
}`;

export class SeasonPainter {
  private readonly renderer: Renderer;
  private readonly target: RenderTexture;
  private readonly tables = new Map<Look, BufferImageSource>();
  private readonly shader: Shader;
  private readonly scene = new Container();
  private readonly uniforms = new UniformGroup({ uMix: { value: 0, type: 'f32' } });
  private shown = '';

  constructor(renderer: Renderer, atlas: Texture) {
    this.renderer = renderer;
    const { width: w, height: h } = atlas.source;
    this.target = RenderTexture.create({
      width: w,
      height: h,
      resolution: 1,
      antialias: false,
      autoGenerateMipmaps: true,
      magFilter: 'nearest',
      minFilter: 'linear',
      mipmapFilter: 'linear',
    });
    this.shader = new Shader({
      glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT, name: 'seasons' }),
      resources: { uAtlas: atlas.source, uFrom: this.table('summer'), uTo: this.table('summer'), seasons: this.uniforms },
    });
    const geometry = new MeshGeometry({
      positions: new Float32Array([0, 0, w, 0, w, h, 0, h]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const mesh = new Mesh({ geometry, shader: this.shader });
    mesh.blendMode = 'none';
    this.scene.addChild(mesh);
  }

  /** The recoloured atlas; use it in place of the loaded one. */
  get texture(): Texture {
    return this.target;
  }

  private table(look: Look): BufferImageSource {
    let t = this.tables.get(look);
    if (!t) {
      t = new BufferImageSource({ resource: colourTable(look), width: TABLE, height: TABLE, scaleMode: 'nearest', alphaMode: 'no-premultiply-alpha' });
      this.tables.set(look, t);
    }
    return t;
  }

  /** Paints again next time, after the graphics card has lost its pictures. */
  forget(): void {
    this.shown = '';
  }

  /** Shows the colours of the date. Returns true if they changed. */
  update(world: World): boolean {
    const { year, month, date } = dateOf(world.day);
    const dayOfYear = (Date.UTC(2001, month, date) - Date.UTC(2001, 0, 1)) / 86_400_000;
    const { from, to, mix } = looksAt((year - 1930) * 365 + dayOfYear, dayOfYear, isWarm(world.map));
    const step = Math.round(mix * STEPS) / STEPS;
    const key = `${from}-${to}-${step}`;
    if (key === this.shown) return false;
    this.shown = key;
    this.shader.resources.uFrom = this.table(from);
    this.shader.resources.uTo = this.table(to);
    this.uniforms.uniforms.uMix = step;
    this.uniforms.update();
    this.renderer.render({ container: this.scene, target: this.target, clear: true, clearColor: [0, 0, 0, 0] });
    this.target.source.updateMipmaps();
    return true;
  }
}
