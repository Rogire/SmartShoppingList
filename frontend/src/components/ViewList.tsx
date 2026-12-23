import type { ShoppingList, ShoppingItem } from "../types/types";
import ListItem from "./ListItem";
import "../styles/components.css"

const ViewList: React.FC<ShoppingList> = (props) => {
  const renderItem = (Item:ShoppingItem) => {
    return <ListItem
      id={Item.id}
      title={Item.title}
      store={Item.store}
      price={Item.price}
      imageUrl={Item.imageUrl}
      url={Item.url}
      createdAt={Item.createdAt}
      updatedAt={Item.updatedAt}
    />
  }
  
  return (
    <div className="ViewList">
      <div className="info">
        <p>{props.title}</p>
        <p>{props.createdAt}</p>
      </div>
      <div className="content">
        {props.items.map(item=>renderItem(item))}        
      </div>
      <div className="info">
        Total:{props.items.reduce((ac,at)=>ac+at.price,0)}
      </div>
    </div>
  )
}

export default ViewList;