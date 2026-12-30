import {useState} from "react";
import {rangeFillStyle} from "../../utils/utils";
import {useAppControls} from "../../hooks/useAppControls";
import {waitForPlayer} from "../../utils/videoAppControls";

export const VolumeLogo = [

  <svg key ='volume0' height="100%" fill="#FFFFFF" xmlns="http://www.w3.org/2000/svg"
       viewBox="0 0 640 512">
    <path
        d="M320 64c0-12.6-7.4-24-18.9-29.2s-25-3.1-34.4 5.3L131.8 160H64c-35.3 0-64 28.7-64 64v64c0 35.3 28.7 64 64 64h67.8L266.7 471.9c9.4 8.4 22.9 10.4 34.4 5.3S320 460.6 320 448V64z"/>
  </svg>,

  <svg key ='volume1' height="100%" fill="#FFFFFF" xmlns="http://www.w3.org/2000/svg"
       viewBox="0 0 640 512">
    <path
        d="M301.1 34.8C312.6 40 320 51.4 320 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352H64c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3zM412.6 181.5C434.1 199.1 448 225.9 448 256s-13.9 56.9-35.4 74.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C393.1 284.4 400 271 400 256s-6.9-28.4-17.7-37.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5z"/>
  </svg>,


  <svg key ='volume2' height="100%" fill="#FFFFFF" xmlns="http://www.w3.org/2000/svg"
       viewBox="30 0 640 512">
    <path
        d="M333.1 34.8C344.6 40 352 51.4 352 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L163.8 352H96c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L298.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3zm172 72.2c43.2 35.2 70.9 88.9 70.9 149s-27.7 113.8-70.9 149c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C507.3 341.3 528 301.1 528 256s-20.7-85.3-53.2-111.8c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zm-60.5 74.5C466.1 199.1 480 225.9 480 256s-13.9 56.9-35.4 74.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C425.1 284.4 432 271 432 256s-6.9-28.4-17.7-37.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5z"/>
  </svg>,

  <svg key ='volume3' height="100%" fill="#FFFFFF" xmlns="http://www.w3.org/2000/svg"
       viewBox="0 0 640 512">
    <path
        d="M533.6 32.5C598.5 85.3 640 165.8 640 256s-41.5 170.8-106.4 223.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C557.5 398.2 592 331.2 592 256s-34.5-142.2-88.7-186.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM473.1 107c43.2 35.2 70.9 88.9 70.9 149s-27.7 113.8-70.9 149c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C475.3 341.3 496 301.1 496 256s-20.7-85.3-53.2-111.8c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zm-60.5 74.5C434.1 199.1 448 225.9 448 256s-13.9 56.9-35.4 74.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C393.1 284.4 400 271 400 256s-6.9-28.4-17.7-37.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM301.1 34.8C312.6 40 320 51.4 320 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352H64c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3z"/>
  </svg>,
  <svg key ='volume4' height="100%" fill="#FFFFFF" xmlns="http://www.w3.org/2000/svg"
       viewBox="0 0 640 512">
    <path
        d="M533.6 32.5C598.5 85.3 640 165.8 640 256s-41.5 170.8-106.4 223.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C557.5 398.2 592 331.2 592 256s-34.5-142.2-88.7-186.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM473.1 107c43.2 35.2 70.9 88.9 70.9 149s-27.7 113.8-70.9 149c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C475.3 341.3 496 301.1 496 256s-20.7-85.3-53.2-111.8c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zm-60.5 74.5C434.1 199.1 448 225.9 448 256s-13.9 56.9-35.4 74.5c-10.3 8.4-25.4 6.8-33.8-3.5s-6.8-25.4 3.5-33.8C393.1 284.4 400 271 400 256s-6.9-28.4-17.7-37.3c-10.3-8.4-11.8-23.5-3.5-33.8s23.5-11.8 33.8-3.5zM301.1 34.8C312.6 40 320 51.4 320 64V448c0 12.6-7.4 24-18.9 29.2s-25 3.1-34.4-5.3L131.8 352H64c-35.3 0-64-28.7-64-64V224c0-35.3 28.7-64 64-64h67.8L266.7 40.1c9.4-8.4 22.9-10.4 34.4-5.3z"/>
  </svg>];

export const Volume = ({player}) => {

  const [volume, setVolume] = useState(1);
  // The level to return to when unmuting.
  const [unmutedVolume, setUnmutedVolume] = useState(1);
  const changeVolume = (level: number) => {
    player.volume(level);
    setVolume(level);
  };
  const toggleMute = () => {
    const newVolume = volume === 0 ? unmutedVolume : 0;
    if (volume !== 0) setUnmutedVolume(volume);
    changeVolume(newVolume);
  };
  useAppControls({
    scope: 'volume', state: {get level() { return player.volume(); }, slider: volume},
    actions: {
      set: {label: 'Set Miteiru player volume (0 mutes, 1 is full volume)',
        args: {level: {type: 'number', minimum: 0, maximum: 1}},
        run: ({level}) => {
          changeVolume(level);
          return waitForPlayer(() => Math.abs(player.volume() - level) < 0.01);
        }},
      toggleMute: {label: volume === 0 ? 'Unmute Miteiru' : 'Mute Miteiru', run: () => {
        toggleMute();
        const level = volume === 0 ? unmutedVolume : 0;
        return waitForPlayer(() => Math.abs(player.volume() - level) < 0.01);
      }},
    },
  });

  return (
      <div className={"animation flex flex-row w-fit gap-2 lg:gap-4 items-center cursor-pointer px-2 lg:px-4"}>
        <button className={"w-fit h-5 justify-self-start animation"} onClick={toggleMute}
                aria-label={volume === 0 ? "Unmute" : "Mute"} title={volume === 0 ? "Unmute" : "Mute"}>
          {VolumeLogo[Math.trunc(volume * 4)]}
        </button>

        <div className={"flex w-16 lg:w-20 justify-center items-center"}>
          <input
              className={"slider"}
              type="range"
              aria-label="Volume"
              min={0}
              max={1}
              step={0.02}
              value={volume}
              style={rangeFillStyle(volume, 0, 1)}
              onChange={event => changeVolume(event.target.valueAsNumber)}
          />
        </div>
      </div>
  )
}
