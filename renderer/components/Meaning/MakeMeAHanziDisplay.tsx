import React, {useState} from "react";
import {Button} from "../Utils/Button";

const MakeMeAHanziDisplay = ({svgMarkup}: {svgMarkup: string}) => {
  const [replay, setReplay] = useState(0);
  if (!svgMarkup) return null;
  const markup = svgMarkup.replace('<svg ', '<svg width="109" height="109" ');
  return (
    <div className="flex flex-col w-auto p-4 gap-4 items-center">
      <Button type="primary" onPress={() => setReplay(count => count + 1)}>Repeat Animation</Button>
      <div key={replay} className="svg-container" dangerouslySetInnerHTML={{__html: markup}} />
    </div>
  );
};

export default MakeMeAHanziDisplay;
