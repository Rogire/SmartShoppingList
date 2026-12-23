import type { ShoppingList } from "../types/types";
import "../styles/components.css"

const SelectionItem: React.FC<ShoppingList> = (props) => {

  return (
    <div className="SelectionItem">
      <div>
        <img src={props.imageUrl} alt="" />
          <p className="btxt">`${props.title}`</p>
      </div>
      <div>
          <p className="btxt">`${props.items.reduce(
            (ac,at)=>ac+at.price,0
          )}`
          `</p>
      </div>
    </div>
  )
}

export default SelectionItem;