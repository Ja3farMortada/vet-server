const SellOrders = require("../models/SellOrdersModel");
const Pet = require("../models/PetsModel");

// add order
exports.addOrder = async (req, res, next) => {
	try {
		const order = req.body.invoice;
		const items = order.items;
		const payment = req.body.payment;

		delete order.items;

		// a deceased pet can't be picked on the sell page (edit invoice still can)
		const deceased = await Pet.getDeceased(order.pet_id);
		if (deceased) {
			return res.status(400).json({
				message: `${deceased.pet_name} is deceased and can't be selected for a new invoice.`,
			});
		}

		const result = await SellOrders.addOrder(order, items, payment);
		const new_order = await SellOrders.getAddedOrderById(result.order);
		res.status(201).json(new_order);
	} catch (error) {
		next(error);
	}
};
exports.editOrder = async (req, res, next) => {
	try {
		const order = req.body;
		const items = order.items;
		delete order.items;

		const result = await SellOrders.editOrder(order, items);
		const new_order = await SellOrders.getAddedOrderById(result.insertId);
		res.status(201).json(new_order);
	} catch (error) {
		next(error);
	}
};
exports.deleteOrder = async (req, res, next) => {
	try {
		const { id } = req.params;
		const { message } = req.query;
		await SellOrders.deleteOrder(id, message);
		res.status(200).json({ message: "Order deleted successfully" });
	} catch (error) {
		next(error);
	}
};
