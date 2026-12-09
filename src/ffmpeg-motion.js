import { FFmpeg as OriginalFFmpeg } from '@ffmpeg/ffmpeg-original';

const SHOT_COUNT = 6;

const MOTION_FILTERS = [
  `zoompan=z='1.03+0.13*sin(PI*on/149)':x='(iw-iw/zoom)*(0.20+0.30*(on/149))':y='(ih-ih/zoom)*0.30':d=150:s=1280x720:fps=30`,
  `zoompan=z='1.18-0.12*sin(PI*on/149)':x='(iw-iw/zoom)*(0.78-0.56*(on/149))':y='(ih-ih/zoom)*(0.20+0.20*sin(PI*on/149))':d=150:s=1280x720:fps=30`,
  `zoompan=z='1.05+0.16*(1-cos(PI*on/149))/2':x='(iw-iw/zoom)*(0.72-0.44*(on/149))':y='(ih-ih/zoom)*(0.30+0.38*(on/149))':d=150:s=1280x720:fps=30`,
  `zoompan=z='1.16-0.11*(on/149)+0.04*sin(2*PI*on/149)':x='(iw-iw/zoom)*(0.28+0.44*(on/149))':y='(ih-ih/zoom)*(0.70-0.42*(on/149))':d=150:s=1280x720:fps=30`,
  `zoompan=z='1.04+0.14*(0.5-0.5*cos(2*PI*on/149))':x='(iw-iw/zoom)*(0.50+0.34*sin(2*PI*on/149))':y='(ih-ih/zoom)*(0.50+0.28*cos(PI*on/149))':d=150:s=1280x720:fps=30`,
  `zoompan=z='1.12+0.10*(on/149)':x='(iw-iw/zoom)*(0.72-0.44*(on/149))':y='(ih-ih/zoom)*(0.24+0.52*(on/149))':d=150:s=1280x720:fps=30`,
];

export class FFmpeg extends OriginalFFmpeg {
  constructor() {
    super();
    this.motionShot = 0;
  }

  exec(args, timeout = -1) {
    const command = [...args];
    const filterIndex = command.indexOf('-vf');

    if (filterIndex !== -1) {
      const filter = command[filterIndex + 1];
      if (typeof filter === 'string' && filter.includes('zoompan=')) {
        const shotIndex = this.motionShot % SHOT_COUNT;
        this.motionShot += 1;

        const zoompanIndex = filter.indexOf('zoompan=');
        const prefix = filter.slice(0, zoompanIndex);
        const suffix = filter.includes(',format=')
          ? ',format=yuv420p'
          : ',format=yuv420p';

        command[filterIndex + 1] = `${prefix}${MOTION_FILTERS[shotIndex]}${suffix}`;
      }
    }

    return super.exec(command, timeout);
  }
}
