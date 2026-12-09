import { FFmpeg as OriginalFFmpeg } from '@ffmpeg/ffmpeg-original';

const SHOT_COUNT = 6;
const MOTION_FILTER = (phase) => (
  `zoompan=z='1.02+0.07*(0.5-0.5*cos(2*PI*on/149))'` +
  `:x='(iw-iw/zoom)*(0.5+0.22*sin(2*PI*on/150+${phase}))'` +
  `:y='(ih-ih/zoom)*(0.5+0.16*cos(2*PI*on/150+${phase}))'` +
  ':d=150:s=1280x720:fps=30'
);

export class FFmpeg extends OriginalFFmpeg {
  constructor() {
    super();
    this.motionShot = 0;
  }

  exec(args, timeout = -1) {
    const command = [...args];
    const filterIndex = command.indexOf('-vf');
    const filter = command[filterIndex + 1];

    if (filterIndex !== -1 && typeof filter === 'string' && filter.includes('zoompan=')) {
      const phase = ((this.motionShot % SHOT_COUNT) * Math.PI) / 3;
      this.motionShot += 1;
      const zoompanIndex = filter.indexOf('zoompan=');
      const prefix = filter.slice(0, zoompanIndex);
      const suffix = filter.includes(',format=') ? ',format=yuv420p' : '';
      command[filterIndex + 1] = `${prefix}${MOTION_FILTER(phase)}${suffix}`;
    }

    return super.exec(command, timeout);
  }
}
