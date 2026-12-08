const router = require('express').Router();
const ctrl = require('../../controllers/admin/bookingHostController');
const { protect } = require('../../middleware/auth');

router.get('/', protect, ctrl.index);
// The day-wise bookable schedule — declared before '/:id' so "roster" isn't read as an id.
router.get('/roster', protect, ctrl.roster);
router.get('/roster/preview', protect, ctrl.rosterPreview);
router.put('/roster', protect, ctrl.updateRoster);
router.get('/:id', protect, ctrl.show);
router.post('/', protect, ctrl.create);
router.put('/:id/status', protect, ctrl.updateStatus);
router.put('/:id', protect, ctrl.update);
router.delete('/:id', protect, ctrl.destroy);

module.exports = router;
