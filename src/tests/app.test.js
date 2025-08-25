const LambdaTester = require('lambda-tester'),
    rewire = require("rewire"),
    app = rewire(`../app/app.js`),
    SUT_handler = app.handler,
    sinon = require('sinon'),
    sinonChai = require("sinon-chai"),
    chai = require('chai'),
    expect = chai.expect;
chai.use(sinonChai);

describe(`Lambda Unit Test`, () => {
    const sinonSandbox = sinon.createSandbox();

    beforeEach(() => {
    });

    afterEach(() => {
        sinonSandbox.restore();
    });

    it(`should call lambda`, async () => {
      expect(1).to.equal(1);
    });
});