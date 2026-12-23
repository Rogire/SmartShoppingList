import "../styles/components.css"
import { useState } from "react";
import type { ButtonProps } from "../types/types";

const Button: React.FC<ButtonProps> = (props) => {
  const [state, setState] = useState("Button");
  const toggle = () => {
    if (state === "Button")
      setState("Button-active")
    else
    {
      setState("Button-active")
      props.action();
    }
  }
  return (
    <div className={state} onClick={toggle}>
      <div style={{display:state == "Button"?"none":"block"}}>
        <input type="text" className="btn-input" />
        <button onClick={toggle}>{props.text}</button>
      </div>
    </div>
  )
}

export default Button;