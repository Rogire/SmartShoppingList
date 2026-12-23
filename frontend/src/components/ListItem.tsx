import type { ShoppingItem } from "../types/types";
import "../styles/components.css"

const ListItem: React.FC<ShoppingItem> = (props) => {
  
  return (
    <div className="ListItem">
      <a href={props.url}>
        <div>
          <img src={props.imageUrl} alt="" />
          <div className="column">
            <p className="btxt">`${props.title}`</p>
            <p className="stxt">`${props.store}`</p>  
          </div>    
        </div>
        <div>
          <div className="column">
            <p className="btxt">`${props.price}`</p>
            <p className="stxt">`${props.updatedAt}`</p>
          </div>
        </div>
      </a>
    </div>
  )
}


export default ListItem;