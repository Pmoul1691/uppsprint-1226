import { createContext, useContext } from "react";

/* Leaf module shared by RoomPipController (provider) and the consumers
 * (MiniRoomView, RoomChrome). Kept in its own file so MiniRoomView can read the
 * PiP context without importing RoomPipController, which imports MiniRoomView,
 * avoiding a circular import. */
export const RoomPipContext = createContext(null);

export const useRoomPip = () => useContext(RoomPipContext);
