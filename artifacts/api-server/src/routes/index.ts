import { Router, type IRouter } from "express";
import healthRouter from "./health";
import stockRouter from "./stock";
import moversRouter from "./movers";

const router: IRouter = Router();

router.use(healthRouter);
router.use(stockRouter);
router.use(moversRouter);

export default router;
