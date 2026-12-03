import { DEFAULT_OPTIONS, type default as RaindropFX, type RaindropOptions } from '../src/index.ts'
import { RainDrop } from '../src/core/raindrop.ts'
import { vec2 } from '../src/core/random.ts'
import { Spawner } from '../src/core/spawner.ts'
import { FILM_STEP_SECONDS } from '../src/core/water-film.ts'
import { WEATHER_PRESETS, type WeatherPreset } from '../src/presets.ts'

export function experimentControls(rain: RaindropFX, setPaused = (paused: boolean) => {
  if (paused) rain.stop()
  else void rain.start()
}, onPresetChange: (preset: WeatherPreset | null) => void = () => {}): () => void {
  const panel=document.querySelector('.controls')!
  const presetSelect = document.getElementById('weather-preset') as HTMLSelectElement
  for (const [id, preset] of Object.entries(WEATHER_PRESETS)) presetSelect.add(new Option(preset.label, id))
  presetSelect.disabled = false
  const markCustom = (event: Event) => {
    const target = event.target
    if (target instanceof HTMLElement && target !== presetSelect && target.id !== 'inspect-stamp'
      && target.matches('input[type="range"], input[type="number"], input[type="checkbox"], select')) {
      presetSelect.value = ''
    }
  }
  panel.addEventListener('input', markCustom)
  panel.addEventListener('change', markCustom)
  function syncPrimary(intensity: number, refraction: number): void {
    // 按组件返回的倍率回显。
    ;(document.getElementById('intensity') as HTMLInputElement).value = String(intensity)
    ;(document.getElementById('intensity-value') as HTMLInputElement).value = String(intensity)
    ;(document.getElementById('refraction') as HTMLInputElement).value = String(refraction)
    ;(document.getElementById('blur') as HTMLInputElement).value = String(rain.options.backgroundBlurSteps)
    ;(document.getElementById('mist') as HTMLInputElement).checked = rain.options.mist
  }
  const details=document.createElement('details')
  details.innerHTML='<summary>融合与运动调参</summary>'
  panel.append(details)
  const sync:(()=>void)[]=[]
  const redraw=()=>{if(!rain.animHandle)rain.render({dt:0,total:0})}
  let benchmarkHandle = 0
  function cancelBenchmark(): void {
    cancelAnimationFrame(benchmarkHandle)
    benchmarkHandle = 0
  }
  const pause = () => setPaused(true)
  const params:[keyof RaindropOptions,string,number,number,number][]=[
    ['averageMass','新生雨滴平均质量',200,10000,100],['massVariation','质量随机幅度',0,0.9,0.05],
    ['mergeRate','质量转移速率',0,30,0.5],
    ['smallDropMass','小滴蒸发判定质量（0=关）',0,4000,50],['smallDropEvaporateBoost','小滴蒸发加速倍率',0,20,0.5],
    ['bodyBlend','主体融合强度',1,4,0.1],

    ['localRefraction','折射距离上限（像素）',0,400,5],
    ['chromaticAberration','色散强度',0,0.3,0.01],

    ['gravity','重力',100,3000,50],['surfaceTension','表面张力',0,80000,500],
    ['pinAcceleration','钉扎加速度',0,2500,10],['pinFrequency','钉扎频率',0.005,0.15,0.005],
    ['releaseWidth','脱扎平滑宽度',10,800,10],['creepSpeed','蠕动速度',0.5,20,0.5],
    ['rearFilmStrength','后缘摊成湿痕（0 为关闭）',0,1,0.05],
    ['waterFilmDeposit','水膜留水比例（每像素）',0,0.003,0.00005],
    ['waterFilmEvaporation','水膜蒸发速率（1/秒，0 关闭）',0,2,0.02],
    ['waterFilmRearRetention','后缘水膜保持（0 为关闭）',0,0.9,0.05],
    ['waterFilmCondensation','水膜凝结补水',0,0.15,0.001],
    ['waterFilmFlow','水膜流动强度',0,12,0.1],
    ['waterFilmPickup','主滴吸收水膜比例',0,1,0.02],
    ['waterFilmDropMass','水膜成滴质量（0 为关闭）',0,300,5],
    ['waterFilmOpacity','水膜可见度',0,1,0.05],
    ['waterFilmFadeThreshold','水膜消隐阈值（越小越晚消失）',0.1,3,0.05],
    ['lateralAcceleration','横飘强度',0,200,5],['fusionRadius','融合半径',0,40,1],
    ['surfaceNoise','轮廓噪声',0,15,0.5],['surfaceFrequency','轮廓频率',0,0.2,0.005],
    ['ellipseScale','雨滴缩放',0.3,2,0.05],['ellipseAspect','基础椭圆度',1,2,0.01],
    ['velocityEllipse','速度拉伸',0,1,0.05],['noiseFlow','噪声流速',0,0.2,0.01],
    ['frontAngle','前缘锥角',10,80,1],['frontReduce','前缘抑制',0,1,0.05],

    ['flatBackgroundStrength','纯色背景透镜补偿',0,1,0.02],
    ['virtualEnvironmentScale','虚拟环境尺度（像素）',60,400,10],
    ['dropletEvaporateTime','微滴蒸发用时（秒·0=关）',0,30,0.5],
  ]
  for(const [key,label,min,max,step] of params) {
    const row=document.createElement('label'), output=document.createElement('output'),input=document.createElement('input')
    row.append(document.createTextNode(label+' '),output);input.type='range';input.min=String(min);input.max=String(max);input.step=String(step);input.setAttribute('aria-label',label)
    const show=()=>{input.value=String(rain.options[key]);output.value=String(rain.options[key])}
    input.oninput=()=>{(rain.options as any)[key]=Number(input.value);show();redraw()};sync.push(show);row.append(input);details.append(row)
  }
  // 仅调节擦除下限，上限固定为 0.95。
  const eraserRow=document.createElement('label'), eraserOut=document.createElement('output'), eraserIn=document.createElement('input')
  eraserRow.append(document.createTextNode('擦除实心阈（0.05=旧行为） '),eraserOut)
  eraserIn.type='range';eraserIn.min='0.05';eraserIn.max='0.95';eraserIn.step='0.05';eraserIn.setAttribute('aria-label','擦除实心阈（0.05=旧行为）')
  const showEraser=()=>{eraserIn.value=String(rain.options.metaballEraserSize[0]);eraserOut.value=eraserIn.value}
  eraserIn.oninput=()=>{rain.options.metaballEraserSize=[Number(eraserIn.value),0.95];showEraser();redraw()}
  sync.push(showEraser);eraserRow.append(eraserIn);details.append(eraserRow)
  const restore=document.createElement('button');restore.textContent='恢复全部默认值'
  restore.onclick=()=>{
    cancelBenchmark()
    rain.resetOptions()
    syncPrimary(rain.getUiState().intensity, rain.getUiState().refraction)
    presetSelect.value = ''
    onPresetChange(null)
    sync.forEach(f=>f());rain.reset();redraw()
  };details.append(restore);sync.forEach(f=>f())

  const qa=document.createElement('details');qa.innerHTML='<summary>验证与性能</summary>';panel.append(qa)
  const result=document.createElement('pre');result.style.whiteSpace='pre-wrap';result.id='merge-test-result'
  let opticalPair: RainDrop[] = []
  const button=(text:string,action:()=>void)=>{const b=document.createElement('button');b.textContent=text;b.onclick=()=>{cancelBenchmark();action()};qa.append(b)}
  button('验证生成质量',()=>{
    const original=rain.options.averageMass
    const records=[]
    try {
      for(const mean of [1200,2400,4800]) {
        rain.options.averageMass=mean
        const spawner=new Spawner(rain.simulator)
        let count=0,sum=0,min=Infinity,max=0
        while(count<2000) {
          for(const drop of spawner.update(0.1).trySpawn()) {
            sum+=drop.mass;min=Math.min(min,drop.mass);max=Math.max(max,drop.mass)
            if(++count>=2000)break
          }
        }
        records.push({target:mean,samples:count,mean:+(sum/count).toFixed(2),min:+min.toFixed(2),max:+max.toFixed(2),pass:Math.abs(sum/count-mean)<mean*0.03})
      }
    } finally {rain.options.averageMass=original}
    result.textContent=JSON.stringify(records,null,2)
  })
  let savedBackground: string | Blob | undefined
  const backgroundRow=document.createElement('label');backgroundRow.textContent='光学验证背景'
  const backgroundSelect=document.createElement('select');backgroundSelect.setAttribute('aria-label','光学验证背景')
  for(const [name,value] of [['原背景','original'],['纯白','#ffffff'],['中灰','#808080'],['近黑','#101318'],['纯红','#ff0000']]) {
    backgroundSelect.add(new Option(name,value))
  }
  backgroundSelect.add(new Option('验证网格','grid'))
  function opticalGrid(width: number, height: number): string {
    const grid = document.createElement('canvas')
    grid.width = width
    grid.height = height
    const ctx = grid.getContext('2d')!
    const colors = ['#7b4040', '#436d59', '#3f6288', '#87704a']
    for (let y = 0; y < height; y += 40) {
      for (let x = 0; x < width; x += 40) {
        const quadrant = Number(x >= width / 2) + 2 * Number(y >= height / 2)
        ctx.fillStyle = colors[quadrant]
        ctx.fillRect(x, y, 40, 40)
        ctx.strokeStyle = '#eee8d8'
        ctx.strokeRect(x, y, 40, 40)
      }
    }
    // 斜线穿过验证双滴的第一滴，便于分辨滴心和水桥处是否存在采样断层。
    ctx.strokeStyle = '#f6da74'
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.moveTo(0, height * 0.18)
    ctx.lineTo(width, height * 0.78)
    ctx.stroke()
    return grid.toDataURL()
  }
  backgroundSelect.onchange=()=>{void (async()=>{
    savedBackground ??= rain.options.background
    if(backgroundSelect.value==='original') await rain.setBackground(savedBackground)
    else if(backgroundSelect.value==='grid') await rain.setBackground(opticalGrid(rain.options.width, rain.options.height))
    else {
      const solid=document.createElement('canvas');solid.width=2;solid.height=2
      const ctx=solid.getContext('2d')!;ctx.fillStyle=backgroundSelect.value;ctx.fillRect(0,0,2,2)
      await rain.setBackground(solid.toDataURL())
    }
    redraw()
  })().catch(error=>{result.textContent=String(error)})}
  backgroundRow.append(backgroundSelect);qa.append(backgroundRow)
  presetSelect.onchange = () => {
    const id = presetSelect.value
    if (!(id in WEATHER_PRESETS)) return
    cancelBenchmark()
    rain.applyPreset(id)
    syncPrimary(rain.getUiState().intensity, rain.getUiState().refraction)
    onPresetChange(WEATHER_PRESETS[id as keyof typeof WEATHER_PRESETS])
    sync.forEach(refresh => refresh())
    if (backgroundSelect.value !== 'original') {
      backgroundSelect.value = 'original'
      backgroundSelect.dispatchEvent(new Event('change'))
    }
    redraw()
  }
  button('大小滴静态光学验证',()=>{
    pause();rain.reset()
    const fixtures = [[0.16,0.38,360],[0.34,0.38,240],[0.18,0.66,150],[0.36,0.66,90],
      [0.12,0.80,30],[0.18,0.80,42],[0.24,0.80,54],[0.30,0.80,69],[0.36,0.80,95],[0.42,0.80,135]]
    for(const [u,v,size] of fixtures) {
      const d=new RainDrop(rain.simulator,vec2(u*rain.options.width,(1-v)*rain.options.height),size)
      d.spread=vec2(0);d.mass=d.mass;rain.simulator.add(d)
    }
    // 同时积累真正的 GPU 微滴；主雨滴不推进物理，方便固定画面对比滑杆。
    rain.render({dt:0.5,total:0})
    result.textContent='固定的主滴从上到下逐渐变小。下排是正常尺寸的主滴；散布的凝结微滴可作参照。'
  })
  button('大滴轮廓对照', () => {
    pause()
    rain.reset()
    const { width, height } = rain.options
    // 模拟尺寸约为可见半径的 13 倍。窄画布等比例缩小，保证三滴分开。
    const scale = Math.min(1, width / 1000, height / 420)
    for (const [x, size, rear] of [[0.16, 440, 0], [0.39, 850, 0], [0.68, 1200, 0.8]]) {
      const d = new RainDrop(rain.simulator, vec2(width * x, height * 0.5), size * scale)
      d.seed = 12.4 + x
      d.seedLat = 27.3 + x
      d.spread = vec2(0)
      d.mass = d.mass
      d.rearFilmY = rear
      rain.simulator.add(d)
    }
    redraw()
    result.textContent = '已固定两个静止滴和一个后缘摊薄的大滴。用验证网格观察直线如何穿过滴心与薄肩。'
  })
  button('后缘湿痕验证', () => {
    pause()
    rain.reset()
    const { width, height } = rain.options
    const size = Math.min(440, Math.max(140, Math.min(width, height) * 0.48))
    for (const [x, film] of [[0.18, 0], [0.43, 0.52], [0.68, 1]]) {
      const drop = new RainDrop(rain.simulator, vec2(x * width, 0.39 * height), size)
      drop.seed = 31.7
      drop.seedLat = 17.3
      drop.spread = vec2(0)
      drop.mass = drop.mass
      drop.velocity.y = film > 0 ? -100 : 0
      drop.rearFilmY = film
      rain.simulator.add(drop)
    }
    redraw()
    result.textContent = '从左到右：静止、刚起滑、滑动中。拖动「后缘摊成湿痕」，对比开启与关闭时的轮廓。'
  })
  function showWaterFilmStatus(message: string): void {
    const { waterFilm } = rain.simulator
    const stats = waterFilm.totals
    result.textContent = `${message}\n膜中 ${waterFilm.totalMass.toFixed(1)} · 蒸发 ${stats.evaporated.toFixed(1)} · 凝结 ${stats.condensed.toFixed(1)}\n`
      + `主滴留水 ${stats.deposited.toFixed(1)} · 吸回 ${stats.absorbed.toFixed(1)} · 排出 ${stats.drained.toFixed(1)}\n`
      + `已成滴 ${stats.drops} 颗 / ${stats.beaded.toFixed(1)} 质量`
  }
  button('水膜场验证', () => {
    pause()
    rain.reset()
    const simulator = rain.simulator
    const { width, height } = rain.options
    const size = Math.min(215, Math.max(100, Math.min(width, height) * 0.34))
    const lanes = [[0.21, 0.28], [0.37, 0.31]]
    for (const [start, end] of lanes) {
      const drop = simulator.spawner.spawn(vec2(start * width, 0.70 * height), size)
      drop.spread = vec2(0)
      drop.mass = drop.mass
      drop.velocity = vec2((end - start) * 140, -120)
      for (let step = 1; step <= 24; step += 1) {
        const { x, y } = drop.pos
        const t = step / 24
        drop.pos.x = (start + (end - start) * t) * width
        drop.pos.y = (0.70 - 0.42 * t) * height
        simulator.exchangeWaterFilm(drop, x, y)
      }
      drop.velocity = vec2(0)
      simulator.add(drop)
    }
    redraw()
    showWaterFilmStatus('主滴已停住。单独推进水膜，可以看残膜如何支撑后缘，以及后缘如何逐渐收圆。')
  })
  button('推进水膜 0.6 秒', () => {
    if (rain.animHandle) {
      showWaterFilmStatus('请先暂停动画或打开「水膜场验证」。')
      return
    }
    for (let step = 0; step < 10; step += 1) rain.simulator.advanceWaterFilm(FILM_STEP_SECONDS)
    redraw()
    showWaterFilmStatus('已推进水膜 0.6 模拟秒。')
  })
  button('局部折射与融合验证',()=>{
    void (async()=>{
      pause();rain.reset()
      savedBackground ??= rain.options.background
      const { width, height } = rain.options
      await rain.setBackground(opticalGrid(width, height))
      backgroundSelect.value='grid'
      const size = Math.min(420, Math.max(120, Math.min(width, height) * 0.42))
      const pairX = width * 0.2
      const pairY = height * 0.3
      const fixtures = [
        [pairX, pairY, size],
        [pairX + size * 0.10, pairY, size * 0.85],
        [width * 0.18, height * 0.65, size],
        [width * 0.36, height * 0.65, size * 0.52],
      ]
      const drops = fixtures.map(([x, y, diameter]) => {
        const drop = new RainDrop(rain.simulator, vec2(x, height - y), diameter)
        drop.spread = vec2(0)
        drop.mass = drop.mass
        rain.simulator.add(drop)
        return drop
      })
      opticalPair = drops.slice(0, 2)
      redraw()
      result.textContent='静态光学场景。左上双滴检查水桥，左下单滴检查滴心；可单独推进质量输送。'
    })().catch(error=>{result.textContent=String(error);console.error(error)})
  })
  button('推进质量输送 0.24 秒', () => {
    const simulator = rain.simulator
    if (rain.animHandle || opticalPair.length !== 2 || !opticalPair.every(drop => simulator.raindrops.includes(drop))) {
      result.textContent = '请先打开「局部折射与融合验证」。'
      return
    }
    const masses = () => opticalPair.map(drop => drop.destroied ? 0 : drop.mass)
    const before = masses()
    for (let step = 0; step < 8; step += 1) simulator.collisionUpdate(0.03)
    const after = masses()
    const display = (values: number[]) => values.map(value => value.toFixed(1)).join(' / ')
    redraw()
    result.textContent = `左上双滴质量 ${display(before)} → ${display(after)}\n`
      + '本次只推进碰撞和质量输送，位置与蒸发冻结。'
  })
  button('恢复原背景',()=>{
    if(savedBackground!==undefined) {
      const background=savedBackground;savedBackground=undefined
      backgroundSelect.value='original'
      void rain.setBackground(background).then(redraw).catch(error=>{result.textContent=String(error)})
    }
  })
  button('验证运动数值',()=>{
    const records=[]
    for(const [size,density] of [[70,1],[95,1],[28,0.2]]) {
      const sim=rain.simulator
      const drop=new RainDrop(sim,vec2(200,500),size,density)
      drop.seed=31.7;drop.seedLat=17.3
      // 这里直接推进单滴而不推进水膜，单独检查积分与尺寸依赖。
      const evaporation=rain.options.evaporate;rain.options.evaporate=0
      let min=1,max=0,finite=true,maxVy=-Infinity,minVy=Infinity
      for(let i=0;i<2000;i++) {
        drop.updateRaindrop({dt:0.03,total:i*0.03})
        min=Math.min(min,drop.slide);max=Math.max(max,drop.slide)
        maxVy=Math.max(maxVy,drop.velocity.y);minVy=Math.min(minVy,drop.velocity.y)
        finite=finite&&Number.isFinite(drop.pos.x+drop.pos.y+drop.velocity.y)
      }
      rain.options.evaporate=evaporation
      records.push({size,density,finite,slide:[+min.toFixed(3),+max.toFixed(3)],vy:[+minVy.toFixed(2),+maxVy.toFixed(2)]})
    }
    result.textContent=JSON.stringify(records,null,2)
  })
  button('左上角与融合验证',()=>{
    pause();rain.reset()
    for(const [x,y] of [[70,70],[350,450],[385,450]]) {
      const d=new RainDrop(rain.simulator,vec2(x,rain.options.height-y),70)
      d.spread=vec2(0);d.mass=d.mass;rain.simulator.add(d)
    }
    rain.render({dt:0,total:0})
    result.textContent='静态：左上角一滴；右下方两滴融合。点击继续正常模拟恢复。'
  })
  function benchmark(physics:boolean): void {
    pause();rain.reset()
    let seed=1234567
    const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
    const populate=()=>{for(let i=rain.simulator.raindrops.length;i<2000;i++) {
      const d=new RainDrop(rain.simulator,vec2(rand()*rain.options.width,rand()*rain.options.height),i%4===0?60+rand()*40:12+rand()*24,i%4===0?1:0.2)
      d.spread=vec2(0);d.mass=d.mass;rain.simulator.add(d)
    }}
    populate()
    let frame=0,last=0;const intervals:number[]=[],cpu:number[]=[]
    const loop=(now:number)=>{
      if(frame>30) intervals.push(now-last)
      last=now;const begin=performance.now()
      if(physics) { rain.simulator.update({dt:0.03,total:frame*0.03});populate() }
      rain.render({dt:physics?0.03:0,total:frame*0.03}, false)
      if(frame>30)cpu.push(performance.now()-begin)
      frame++
      if(frame<211)benchmarkHandle=requestAnimationFrame(loop)
      else {
        intervals.sort((a,b)=>a-b);cpu.sort((a,b)=>a-b)
        benchmarkHandle=0
        result.textContent=JSON.stringify({test:physics?'2000 滴持续满载（物理+渲染，每帧补齐）':'2000 滴静态渲染（不含物理）',resolution:[rain.options.width,rain.options.height],fps:Math.round(1000/(intervals.reduce((a,b)=>a+b,0)/intervals.length)),frameP95:intervals[Math.floor(intervals.length*0.95)],cpuP95:cpu[Math.floor(cpu.length*0.95)],tiles:rain.renderer.metaball.stats},null,2)
      }
    };benchmarkHandle=requestAnimationFrame(loop)
  }
  button('2000 滴渲染基准',()=>benchmark(false))
  button('2000 滴完整基准',()=>benchmark(true))
  button('继续正常模拟',()=>{rain.reset();setPaused(false)})
  const inspector = document.querySelector<HTMLInputElement>('#inspect-stamp')!
  inspector.checked = new URLSearchParams(location.search).get('optics') === 'stamp'
  qa.append(result)
  return cancelBenchmark
}
